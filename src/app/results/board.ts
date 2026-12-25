// What the tiles of the event board share: where every report is, with a mark and words for it, and which phones somebody has to find.
import type { NewResults } from "../../shared/api.ts";
import { isSame, type Cell, type State } from "../../shared/coverage.ts";
import { LASTS } from "../../shared/schedule.ts";
import { list } from "../../shared/text.ts";
import type { Match } from "../../shared/types.ts";
import { clockOf, dayInWords, dayOf } from "../common/times.ts";
import type { IconName } from "../style/icons.ts";
import type { OnPage } from "./onPage.ts";

/** "qm9 blue3" */
export const placeOf = ({ match, seat }: Cell): string => match + " " + seat;

/* ---------- in words ---------- */

interface Look {
  icon?: IconName; // none for the check, which board.css draws, and none for what is not played yet
  mark: "solid" | "framed" | "dashed" | "thin"; // its shape, see board.css
  words: string; // they also follow a number, such as "3 missing"
  /** What is known about it, and what to do now. */
  says(cell: Cell, page: Pick<OnPage, "isAdmin" | "asOf">): [known: string, todo: string];
}
const TO_A_SIGNAL = "Take it to a signal and open the app there. It sends by itself.";
const itsPhone = ({ scout }: Cell) => (scout ? scout + "’s phone" : "a phone");
const joined = (parts: string[], between: string) => parts.filter(Boolean).join(between);

/** In the order in which somebody has to act. */
export const STATES: Record<State, Look> = {
  "missing": {
    icon: "alert", mark: "framed", words: "missing",
    says({ scout }, { isAdmin }) {
      if (!isAdmin) return ["Missing", ""];
      const known = scout ? "Missing. Ask " + scout : "Missing, and nobody is planned for this robot";
      return [known, "If nobody has it, watch the video of the match and fill it in."];
    },
  },
  "begun": {
    icon: "pencil", mark: "framed", words: "begun, not saved",
    says: ({ scout }) => [(scout || "Somebody") + " has begun it and not saved it", scout && "Ask " + scout + " to finish it under My reports."],
  },
  "silent": {
    icon: "wifioff", mark: "dashed", words: "on a silent phone",
    says: (cell, { asOf }) => [itsPhone(cell) + " has been silent since " + timeOf(cell.since!, asOf), TO_A_SIGNAL],
  },
  "on a phone": {
    icon: "phone", mark: "dashed", words: "on a phone",
    says: cell => ["On " + itsPhone(cell) + ", not sent", TO_A_SIGNAL],
  },
  "other robot": {
    icon: "hash", mark: "framed", words: "with another number",
    says: ({ scout, team, reports: [report] }) => [
      "The report says " + report!.team + ", the schedule " + team,
      "If the report is wrong, " + (scout || "its scout") + " can correct it under My reports.",
    ],
  },
  "twice": {
    icon: "copy", mark: "framed", words: "reported twice",
    says: ({ reports }) => [
      joined([reports.length + " reports", list([...new Set(reports.flatMap(({ scout }) => scout || []))])], ", "),
      "They count as one match. If one is about another robot, its scout can correct it under My reports.",
    ],
  },
  "being written": {
    icon: "clock", mark: "thin", words: "being written",
    says: () => ["Still being written", "The match has only just ended."],
  },
  "in": {
    mark: "solid", words: "in",
    says({ scout, reports: [report] }, { asOf }) {
      const saved = report!.savedAt && "saved " + timeOf(report!.savedAt, asOf); // a report that is made up has no time
      return ["The report is in", joined([scout && "By " + scout, saved], ", ") + "."];
    },
  },
  "not played": {
    mark: "thin", words: "not played yet",
    says: ({ scout, team }) => [team ? "Not played yet" : "The schedule has no robot here yet", scout && scout + " watches it."],
  },
};

const isToday = (at: string, asOf: number) => dayOf(new Date(at)) === dayOf(new Date(asOf));
/** "9:12 AM", or only the day when that was not today. */
export const timeOf = (at: string, asOf: number): string =>
  (isToday(at, asOf) ? clockOf(new Date(at)) : dayInWords(dayOf(new Date(at)), asOf));

/* ---------- phones ---------- */

const HOUR = 60 * 60_000;
export type Phone = NewResults["phones"][number] & { seenAt: string; likely: number }; // likely: so many missing reports are probably on it

/**
 * Phones that somebody has to take to a signal, the longest silent first. Before the others come those that hold something for sure, or
 * most likely do because reports of their scout are missing. off: so many were last heard of on another day with nothing on them. Those are
 * only switched off, because their scouts have gone home.
 */
export function phonesToFind({ phones, results: { event }, coverage, asOf }: OnPage): { found: Phone[]; off: number } {
  const dayBefore = Date.parse(event?.starts ?? "") - 24 * HOUR, silent = (coverage?.notIn ?? []).filter(({ state }) => state === "silent");
  const likelyOn = (name: string) => silent.filter(({ scout }) => isSame(scout, name)).length;
  const all = phones.flatMap((phone): Phone[] => (phone.seenAt ? [{ ...phone, seenAt: phone.seenAt, likely: likelyOn(phone.name) }] : []))
    .filter(({ seenAt }) => !(Date.parse(seenAt) < dayBefore)).sort((a, b) => a.seenAt.localeCompare(b.seenAt));
  const holding = all.filter(({ waiting, likely }) => waiting + likely > 0), others = all.filter(phone => !holding.includes(phone));
  const today = others.filter(({ seenAt }) => isToday(seenAt, asOf)), until = silentBefore(event?.matches ?? [], asOf);
  return { found: [...holding, ...today.filter(({ seenAt }) => Date.parse(seenAt) < until)], off: others.length - today.length };
}

/** Whoever was last heard of before that, in ms, has had something to send since. During a break nobody has, and so nobody is silent. */
function silentBefore(matches: Match[], asOf: number): number {
  const times = matches.flatMap(({ time }) => time ?? []), last = times.findLast(time => asOf / 1000 > time + LASTS) ?? 0;
  return Math.min(asOf - HOUR, times.length ? last * 1000 : Infinity);
}
