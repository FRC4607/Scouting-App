// What is going on right now: the match on the field, and what is wrong with the setup.
import type { Status } from "../../shared/api.ts";
import { isOn, isOver } from "../../shared/schedule.ts";
import { count, list } from "../../shared/text.ts";
import type { Match } from "../../shared/types.ts";
import { dayInWords, moment } from "./words.ts";

const BEFORE = 2 * 60, LASTS = 8 * 60; // seconds

/** The match on the field, probably, because the times are planned ones. A match with a score is over. */
export const playedNow = (matches: Match[], now: number): Match | undefined =>
  matches.findLast(({ time, score }) => time !== null && !score && now / 1000 > time - BEFORE && now / 1000 < time + LASTS);

/* ---------- what is wrong ---------- */

/** The parts of the Setup screen, as they are called in the address of a link. */
export type PartId = "event" | "scouts" | "phones" | "forms" | "tables" | "safety";

/** One sentence, and which part of the screen puts it right. */
interface Problem {
  part: PartId;
  says: string;
}

/** now is the time of the server. */
export function problemsOf(status: Status, now: number): Problem[] {
  const parts: [PartId, string | null][] = [
    ["event", eventProblem(status, now)],
    ["phones", phoneProblem(status)],
    ["phones", silenceProblem(status, now)],
    ["safety", asideProblem(status)],
    ["safety", backupProblem(status, now)],
    ["tables", status.tables.problem],
  ];
  return parts.flatMap(([part, says]) => (says ? { part, says } : []));
}

function eventProblem({ event, tba, loaded }: Status, now: number): string | null {
  if (!event) return "No event is active, so scouts have no matches. Choose one or load one.";
  if (event.practice) return event.name + " is active, and it is only for practice. Choose the real event before it begins.";
  if (isOver(event, now)) return event.name + " ended on " + dayInWords(event.ends, now) + ". Choose the next event before it begins.";
  if (!isOn(event, now) || event.matches.length) return null;
  return event.name + " has no schedule yet. " + (tba && loaded ? "Refresh the event, or type the matches by hand." : "Type the matches by hand.");
}

function phoneProblem({ devices }: Status): string | null {
  const holding = devices.filter(device => device.waiting > 0), names = holding.map(device => device.name + " (" + device.waiting + ")");
  if (!holding.length) return null;
  const [phones, them] = holding.length === 1 ? ["1 phone still holds", "it"] : [holding.length + " phones still hold", "them"];
  return phones + " reports or photos that are not here yet: " + list(names) + ". Take " + them + " to a signal and open the app.";
}

const HOUR = 60 * 60 * 1000, MOST = 5; // names in one sentence

/**
 * A phone without signal cannot say what it holds, so nobody here knows. In the evening every phone that has sent its last report
 * was heard of after the last match, and then nothing is wrong.
 */
function silenceProblem({ event, devices }: Status, now: number): string | null {
  if (!event || event.practice || !isOn(event, now)) return null;
  const played = event.matches.findLast(({ time }) => time !== null && now / 1000 > time + LASTS)?.time ?? 0;
  const since = Date.parse(event.starts) - 24 * HOUR, until = Math.min(played * 1000, now - HOUR);
  const names = devices.filter(({ seenAt }) => seenAt && Date.parse(seenAt) > since && Date.parse(seenAt) < until).map(device => device.name);
  if (!names.length) return null;
  const shown = names.length > MOST ? [...names.slice(0, MOST - 1), names.length - MOST + 1 + " more"] : names, isOne = names.length === 1;
  return list(shown) + (isOne ? " was" : " were") + " last heard of before a match that is over by now. There may be reports on "
    + (isOne ? "that phone" : "those phones") + " that nobody here knows of.";
}

function asideProblem({ aside }: Status): string | null {
  if (!aside.length) return null;
  const them = aside.length === 1 ? "it" : "them";
  return count(aside.length, "upload was", "uploads were") + " set aside, because the server could not take " + them + " as sent.";
}

const LONGEST = 36 * HOUR; // from one night to the next, and some patience

function backupProblem({ backup }: Status, now: number): string | null {
  if (!backup) return null;
  if (backup.problem) return backup.problem;
  if (!backup.at) return "There is no backup yet. The server makes one every night at 3.";
  if (now - Date.parse(backup.at) < LONGEST) return null;
  return "The last backup is from " + moment(backup.at, now) + ". The server should make one every night.";
}
