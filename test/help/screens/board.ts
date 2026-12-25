// An event that has been going on for hours, for the tests of the event board: many matches with their reports, and phones that are late.
import { liveDesigns } from "../../../src/server/db/designs.ts";
import { eventInfo, saveTyped } from "../../../src/server/db/events.ts";
import { SCOUTS } from "../../../src/shared/madeup.ts";
import { SEATS, teamIn } from "../../../src/shared/schedule.ts";
import { uuid } from "../../../src/shared/text.ts";
import type { EventInfo, Match, Report } from "../../../src/shared/types.ts";
import { send } from "./results.ts";
import type { setup } from "./setup.ts";

type Here = ReturnType<typeof setup>;
const EVENT = "2027demo", EVERY = 8; // minutes from one match to the next
const before = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A match report that was saved so many minutes ago. */
export const report = (here: Here, about: Partial<Report>, ago = 10): Promise<Report> =>
  send(here, {}, { ...about, startedAt: before(ago), savedAt: before(ago) });

interface Day {
  over: number; // so many matches are over
  of?: number; // matches of the whole event
  ago?: number; // minutes since the last one ended
  without?: string[]; // reports that nobody has sent, such as "qm9 blue3"
  change?: (event: EventInfo) => Partial<EventInfo>;
}
/** The demo event becomes a longer one. The six scouts of the plan have reported every robot of the matches that are over. */
export async function play(here: Here, { over, of = 80, ago = 10, without = [], change }: Day): Promise<EventInfo> {
  const demo = (await eventInfo(here.db, EVENT))!, sinceEnd = (n: number) => ago + (over - n) * EVERY;
  const matches = Array.from({ length: of }, (_, n): Match => {
    const robots = SEATS.map((_, seat) => demo.teams[(n * 7 + seat * 5) % demo.teams.length]!.number); // six different ones
    const time = Math.round(Date.parse(before(sinceEnd(n + 1) + 3)) / 1000);
    return { key: "qm" + (n + 1), time, red: robots.slice(0, 3), blue: robots.slice(3) };
  });
  await here.db.query("delete from app.reports", []);
  await here.db.query("delete from app.events where key = $1", [EVENT]);
  await saveTyped(here.db, { ...demo, matches, ...change?.({ ...demo, matches }) });
  for (const [n, match] of matches.slice(0, over).entries()) for (const seat of SEATS)
    if (!without.includes(match.key + " " + seat))
      await report(here, { match: match.key, seat, team: teamIn(match, seat), scout: SCOUTS[seat] }, sinceEnd(n + 1));
  return (await eventInfo(here.db, EVENT))!;
}

interface Contact {
  ago?: number; // minutes since the server has heard of it
  holds?: string[]; // match reports that are only on it, such as "qm9 blue3"
  photos?: number; // the same for photos
  begun?: string[]; // the same for reports that somebody has begun there and not saved
}
/** A phone that has joined and has said what it holds. */
export async function phone(here: Here, name: string, { ago = 0, holds = [], photos = 0, begun = [] }: Contact = {}): Promise<void> {
  const call = await here.scout(name), { live } = (await liveDesigns(here.db)).find(({ slug }) => slug === "match")!;
  const at = (place: string) => {
    const [match, seat] = place.split(" ");
    return { id: uuid(), form: live.design, event: EVENT, match, seat, team: null };
  };
  const reports = holds.map(place => ({ ...at(place), revision: 1, hash: "not here", version: live.id }));
  const pictures = Array.from({ length: photos }, () => ({ id: uuid(), report: uuid(), sha256: "not here" }));
  await call("POST", "/api/hello", { app: "dev", store: null, draws: [], versions: [], reports, photos: pictures, begun: begun.map(at) });
  await here.db.query("update app.devices set seen_at = $2 where name = $1", [name, before(ago)]);
}
