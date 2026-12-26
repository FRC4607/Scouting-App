// What the tests of the Setup screen need on top of the stage: everything as on the first day, admins who have the screen open,
// scouts whose phones only talk to the server, and somebody who stands in for The Blue Alliance.
import type { RequestListener } from "node:http";
import { after } from "node:test";
import type { BrowserContextOptions, Page } from "playwright-core";
import type { Status } from "../../../src/shared/api.ts";
import { uuid } from "../../../src/shared/text.ts";
import type { Match, Team } from "../../../src/shared/types.ts";
import { makeInvite } from "../../../src/server/db/people.ts";
import { saveSetting } from "../../../src/server/db/settings.ts";
import { listen } from "../ports.ts";
import { press } from "./scout.ts";
import { stage, type Stage } from "./stage.ts";

type Call = (method: string, path: string, body?: object) => Promise<any>;

interface Setup extends Stage {
  blueAlliance: Alliance;
  /** A new laptop or phone of an admin, on which the Setup screen is open. */
  admin(options?: BrowserContextOptions & { name?: string }): Promise<Page>;
  /** A scout whose phone has joined, and has told the server how many reports it still holds. Gives a way to talk to the server like that phone. */
  scout(name: string, holds?: number, more?: { unfinished?: number; sameName?: boolean }): Promise<Call>;
}

interface Wishes {
  begin?: () => Promise<void>; // runs once, when everything stands
}
/** Call it once at the top of a test file. */
export function setup({ begin }: Wishes = {}): Setup {
  const blueAlliance: Alliance = { events: {}, isDown: false };
  let close = async () => {};
  const here = Object.assign(stage({
    kind: "development", then: begin,
    async tba() {
      const server = await listen(allianceSays(blueAlliance));
      close = server.close;
      return server.base;
    },
  }), { blueAlliance }) as Setup;
  after(() => close());

  const { fresh } = here;
  here.fresh = async () => {
    Object.assign(blueAlliance, { events: {}, isDown: false });
    await fresh();
    const at = new Date().toISOString();
    await saveSetting(here.db, "backup", { at, copiedAt: at, triedAt: at, place: null, problem: null });
  };

  here.admin = async ({ name = "Sam", ...options } = {}) => {
    const place = { locale: "en-US", timezoneId: "America/Chicago" };
    const page = await here.phone({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", ...place, ...options });
    await page.goto(here.url + "/open#" + (await makeInvite(here.db, name)));
    await page.fill("[name=name]", name);
    await press(page, "Join");
    const next = button(page, "Go to Setup");
    await next.or(page.getByText("tap the button once more")).waitFor();
    if (!(await next.count())) await press(page, "Join"); // this admin has another device with the same name
    await press(page, "Go to Setup");
    await page.getByRole("navigation", { name: "Parts of this page" }).waitFor();
    return page;
  };

  here.scout = async (name, holds = 0, { unfinished = 0, sameName = false } = {}) => {
    let cookie = "";
    const call = async (method: string, path: string, body?: object) => {
      const answer = await fetch(here.url + path, { method, headers: { cookie }, body: body && JSON.stringify(body) });
      cookie = answer.headers.get("set-cookie")?.split(";")[0] ?? cookie;
      return answer.json();
    };
    const { error } = await call("POST", "/api/join", { code: "DEMO-DEMO", name, installation: uuid(), sameName });
    if (error) throw new Error(error);
    const one = { event: "2027demo", match: "qm9", team: "9971", seat: "blue1" };
    const reports = Array.from({ length: holds }, () => ({ id: uuid(), revision: 1, hash: "not here", ...one }));
    const begun = Array.from({ length: unfinished }, () => ({ id: uuid(), ...one }));
    await call("POST", "/api/hello", { app: "dev", store: null, draws: [], versions: [], reports, photos: [], begun });
    return call;
  };
  return here;
}

/* ---------- on the screen ---------- */

export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
/** The state as the server has it. */
export async function statusOf(page: Page): Promise<Status> {
  return page.evaluate(() => fetch("/api/admin/status").then(answer => answer.json()));
}
/** Answers a question. A tap counts only half a second after the question came up. */
export async function sayYes(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(550);
  await button(page, name).click();
}

/* ---------- The Blue Alliance ---------- */

/** What it knows, by the key of the event. Tests change it, or let it hang up on everybody. */
interface Alliance {
  events: Record<string, { name: string; day: string; teams: Team[]; matches: Match[] }>;
  isDown: boolean;
}

/** The same addresses and the same kind of answers, but nobody outside is asked. */
function allianceSays(world: Alliance): RequestListener {
  const side = (numbers: string[]) => ({ score: -1, team_keys: numbers.map(number => "frc" + number) });
  return (ask, answer) => {
    const [, key = "", part = ""] = /^\/event\/(\w+)(?:\/(teams|matches))?\/simple$/.exec(ask.url!) ?? [], event = world.events[key];
    if (world.isDown) return void ask.socket.destroy();
    if (!event) return void answer.writeHead(404).end("{}");
    const parts: Record<string, unknown> = {
      "": { key, name: event.name, start_date: event.day, end_date: event.day },
      "teams": event.teams.map(team => ({ key: "frc" + team.number, nickname: team.name })),
      "matches": event.matches.map(({ key: match, time, red, blue }) =>
        ({ key: key + "_" + match, time, alliances: { red: side(red), blue: side(blue) } })),
    };
    answer.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(parts[part]));
  };
}
