// Opens the database and makes it ready, every time the server starts. An empty one gets its tables, the first forms and an event
// to practice with. An older one becomes current. Development also gets an event that is going on right now.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { madeUpAnalysis, madeUpAnswers, SCOUTS } from "../shared/madeup.ts";
import { SEATS, teamIn } from "../shared/schedule.ts";
import { hashOf, uuid } from "../shared/text.ts";
import type { EventInfo, FormDoc, Match, Report, Seat, Version } from "../shared/types.ts";
import type { Config } from "./config.ts";
import { freeSlug, hasFirst, liveDesigns, renewAsked } from "./db/designs.ts";
import { chooseEvent, eventInfo, saveAnalysis, saveTyped } from "./db/events.ts";
import { openEmbedded, openServer, waitUntilReady, type Db } from "./db/open.ts";
import { publish } from "./db/publish.ts";
import { keepReport, resultsOf } from "./db/reports.ts";
import { saveSetting, setting } from "./db/settings.ts";
import { hasTables, runSteps } from "./db/steps.ts";
import { letToolsIn, prepareTools, updateViews } from "./db/views.ts";
import { logProblem } from "./errors.ts";
import { makeSecret, makeTeamCode } from "./signin.ts";

export async function openDatabase(config: Config, name?: string): Promise<Db> {
  return config.database ? openServer(config.database, name) : openEmbedded(join(config.data, "db"));
}

export async function prepareDatabase(db: Db, config: Config): Promise<void> {
  await waitUntilReady(db);
  if (config.dev) await refuseRealData(db); // first of all, because the steps of an unfinished release would do harm there too
  await runSteps(db);
  if (config.dev) await saveSetting(db, "development", true);
  await openForTools(db, config);
  await firstStart(db);
  if (config.dev) await startDemo(db);
  await updateViews(db);
}

/** When this does not work, scouts do not have to wait for it. The Setup screen says so. */
async function openForTools(db: Db, config: Config): Promise<void> {
  let problem: string | null = null;
  try {
    await prepareTools(db);
    if (!config.dev) await letToolsIn(db, config.toolsPassword);
  } catch (e) {
    logProblem("The role for outside tools could not be set up", e);
    problem = "Outside programs cannot sign in to the tables. The log of the server says why.";
  }
  await saveSetting(db, "toolsProblem", problem);
}

/** The demo gives everybody a code to join. That must never happen to the real data, not even through a wrong DEV_DATABASE_URL. */
async function refuseRealData(db: Db): Promise<void> {
  const isUsed = (await hasTables(db)) && (await setting(db, "store")) !== null;
  if (isUsed && !(await setting(db, "development")))
    throw new Error("This is not a development database. Take DEV_DATABASE_URL out, or let it point to an empty one.");
}

/* ---------- the first start ---------- */

const FIRST = ["match", "pit", "ranking", "look", "teams", "board", "picklist", "planner", "team"]; // files in start/, in the order in which people see them

/* 18 made-up teams, and a plan in which each of them plays nine times. */
const TEAMS = {
  9971: "Gear Grinders", 9972: "Iron Moose", 9973: "Voltage Vikings", 9974: "Prairie Bots", 9975: "Torque Theory", 9976: "North Star",
  9977: "Copper Foxes", 9978: "Static Shock", 9979: "Lake Effect", 9980: "Bolt Brigade", 9981: "Red Pine", 9982: "Loon Logic",
  9983: "Quarry Works", 9984: "Night Shift", 9985: "Granite Gears", 9986: "Wild Rice", 9987: "Snow Plow", 9988: "Tin Lizzies",
};
const MATCHES = 27;

function lineup(match: number): string[] {
  const round = Math.floor((match - 1) / 3), place = ((match - 1) % 3) * 6, numbers = Object.keys(TEAMS);
  return Array.from({ length: 6 }, (_, seat) => numbers[((place + seat) * 5 + round * 7) % numbers.length]!);
}

/** timeOf gives the time of the first, second, third match and so on. */
function madeUpEvent(key: string, name: string, day: string, timeOf: (match: number) => number | null) {
  const matches = Array.from({ length: MATCHES }, (_, before) => {
    const number = before + 1, teams = lineup(number);
    return { key: "qm" + number, time: timeOf(number), red: teams.slice(0, 3), blue: teams.slice(3) };
  });
  const teams = Object.entries(TEAMS).map(([number, name]) => ({ number, name }));
  return { key, name, starts: day, ends: day, teams, matches } satisfies Partial<EventInfo>;
}

/** When it was finished before, it only adds what is new since. When it stopped halfway, it goes on. A backup that was put back needs it too. */
export async function firstStart(db: Db): Promise<void> {
  if (!(await setting(db, "sealKey"))) await saveSetting(db, "sealKey", makeSecret()); // also in a database from before there was one
  const isFirst = !(await setting(db, "started"));
  if (isFirst) {
    await saveSetting(db, "store", uuid());
    await saveSetting(db, "teamCode", makeTeamCode());
  }
  // Whatever does not fit what is here already, the server has to start all the same.
  await renewAsked(db).catch(e => logProblem("The questions of the forms could not be worked out again", e));
  for (const slug of FIRST) {
    const doc = JSON.parse(readFileSync(join(import.meta.dirname, "start", slug + ".json"), "utf8"));
    if (await hasFirst(db, slug, doc.kind)) continue;
    const work = publish(db, await freeSlug(db, slug), { doc, base: null, same: [], note: "First version" }, "First start");
    // A newer release can bring more of them.
    await (isFirst ? work : work.catch(e => logProblem("The first version of " + slug + " could not be published", e)));
  }
  if (!isFirst) return;
  await saveTyped(db, { ...madeUpEvent("practice", "Practice", new Date().toISOString().slice(0, 10), () => null), practice: true });
  await chooseEvent(db, "practice"); // so that the app can be tried at once
  await saveSetting(db, "started", true);
}

/* ---------- development ---------- */

export const DEMO_CODE = "DEMODEMO";
const EVENT = "2027demo", PLAYED = 8, MINUTES = 8; // matches that are over, and minutes from one to the next

/**
 * An event that is going on right now, with reports from its first matches.
 * Only for a database that --dev made: with this code, anybody could join the real server.
 */
export async function startDemo(db: Db): Promise<void> {
  const today = new Date().toLocaleDateString("en-CA"); // like "2027-03-14". In the evening it is tomorrow already in Greenwich
  const now = Math.floor(Date.now() / 60_000) * 60; // in seconds, a full minute
  const timeOf = (match: number) => now + (match - PLAYED - 0.5) * MINUTES * 60;
  await saveTyped(db, { ...madeUpEvent(EVENT, "Demo event", today, timeOf), practice: false });
  await chooseEvent(db, EVENT);
  await saveSetting(db, "teamCode", DEMO_CODE);
  await saveSetting(db, "seats", SCOUTS);

  const design = (await liveDesigns(db)).find(d => d.slug === "match"), event = (await eventInfo(db, EVENT))!;
  if (event) await saveAnalysis(db, EVENT, madeUpAnalysis(event, PLAYED));
  if (!design || (await resultsOf(db, EVENT, design.id)).length) return;
  // Not from the last two: whoever joins now is offered these as well, and would only hear that somebody has reported them already.
  for (const [n, match] of event.matches.slice(0, PLAYED - 2).entries())
    for (const seat of SEATS) {
      const report = madeUpReport(design.live as Version<FormDoc>, match, seat, n);
      await keepReport(db, "demo", { report, hash: await hashOf(report), clockOff: 0 });
    }
}

function madeUpReport(form: Version<FormDoc>, match: Match, seat: Seat, n: number): Report {
  const at = new Date(match.time! * 1000 + 150_000).toISOString(); // the end of the match
  return {
    id: uuid(), form: form.design, version: form.id, revision: 1,
    event: EVENT, match: match.key, team: teamIn(match, seat), seat, scout: SCOUTS[seat], outcome: "played",
    answers: madeUpAnswers(form.doc, n * 7 + SEATS.indexOf(seat) * 5), untapped: [], startedAt: at, savedAt: at,
  };
}
