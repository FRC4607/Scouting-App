// Opens the database and makes it ready, every time the server starts. An empty one gets its tables, the first forms and an event
// to practice with. An older one becomes current. Development also gets an event that is going on right now.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { questionsOf, startAnswers } from "../shared/form.ts";
import { SEATS, teamIn } from "../shared/schedule.ts";
import { hashOf, uuid } from "../shared/text.ts";
import { NA } from "../shared/types.ts";
import type { Answer, EventInfo, FormDoc, Item, Match, Report, Seat, Version } from "../shared/types.ts";
import type { Config } from "./config.ts";
import { designBy, liveDesigns } from "./db/designs.ts";
import { eventInfo, saveTyped } from "./db/events.ts";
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

const FIRST = ["match", "pit", "ranking", "look"]; // files in start/, in the order in which scouts see them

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

/** Does nothing when it was finished before. When it stopped halfway, it goes on. */
export async function firstStart(db: Db): Promise<void> {
  if (!(await setting(db, "sealKey"))) await saveSetting(db, "sealKey", makeSecret()); // also in a database from before there was one
  if (await setting(db, "started")) return;
  await saveSetting(db, "store", uuid());
  await saveSetting(db, "teamCode", makeTeamCode());
  for (const slug of FIRST) {
    if (await designBy(db, "slug", slug)) continue;
    const doc = JSON.parse(readFileSync(join(import.meta.dirname, "start", slug + ".json"), "utf8"));
    await publish(db, slug, { doc, base: null, same: [], note: "First version" }, "First start");
  }
  await saveTyped(db, { ...madeUpEvent("practice", "Practice", new Date().toISOString().slice(0, 10), () => null), practice: true });
  await saveSetting(db, "event", "practice"); // so that the app can be tried at once
  await saveSetting(db, "started", true);
}

/* ---------- development ---------- */

export const DEMO_CODE = "DEMODEMO";
const EVENT = "2027demo", PLAYED = 8, MINUTES = 8; // matches that are over, and minutes from one to the next
const SCOUTS: Record<Seat, string> = { red1: "Jonah", red2: "Avery", red3: "Priya", blue1: "Mia", blue2: "Theo", blue3: "Sam" };
const COMMENTS = [
  "Fast cycles, clean driving", "Jammed once, cleared it", "Plays strong defense", "Slow to line up", "Great in auto", "Smooth all match",
];

/**
 * An event that is going on right now, with reports from its first matches.
 * Only for a database that --dev made: with this code, anybody could join the real server.
 */
export async function startDemo(db: Db): Promise<void> {
  const today = new Date().toISOString().slice(0, 10), now = Math.floor(Date.now() / 60_000) * 60; // in seconds, a full minute
  const timeOf = (match: number) => now + (match - PLAYED - 0.5) * MINUTES * 60;
  await saveTyped(db, { ...madeUpEvent(EVENT, "Demo event", today, timeOf), practice: false });
  await saveSetting(db, "event", EVENT);
  await saveSetting(db, "teamCode", DEMO_CODE);
  await saveSetting(db, "seats", SCOUTS);

  const design = (await liveDesigns(db)).find(d => d.slug === "match"), event = (await eventInfo(db, EVENT))!;
  if (!design || (await resultsOf(db, EVENT, design.id)).length) return;
  // Not from the last two: whoever joins now is offered these as well, and would only hear that somebody has reported them already.
  for (const [n, match] of event.matches.slice(0, PLAYED - 2).entries())
    for (const seat of SEATS) {
      const report = madeUpReport(design.live as Version<FormDoc>, match, seat, n);
      await keepReport(db, "demo", { report, hash: await hashOf(report), clockOff: 0 });
    }
}

function madeUpReport(form: Version<FormDoc>, match: Match, seat: Seat, n: number): Report {
  const answers = startAnswers(form.doc), at = new Date(match.time! * 1000 + 150_000).toISOString(); // the end of the match
  for (const [q, item] of questionsOf(form.doc).entries()) {
    const mix = n * 7 + SEATS.indexOf(seat) * 5 + q * 3;
    answers[item.id] = madeUpAnswer(item, mix) ?? answers[item.id]!;
  }
  return {
    id: uuid(), form: form.design, version: form.id, revision: 1,
    event: EVENT, match: match.key, team: teamIn(match, seat), seat, scout: SCOUTS[seat], outcome: "played",
    answers, untapped: [], startedAt: at, savedAt: at,
  };
}

/** Looks random and is the same every time. */
function madeUpAnswer(item: Item, mix: number): Answer {
  if (item.type === "counter") return mix % 9;
  if (item.type === "yesno") return mix % 11 === 0;
  if (item.type === "rating") return item.set.extra && mix % 6 === 0 ? NA : (mix % 5) + 1;
  return item.type === "text" ? COMMENTS[mix % COMMENTS.length]! : null;
}
