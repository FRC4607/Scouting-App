// What the tiles of the event board share: where every report is, with a mark and words for it.
import type { Cell, State } from "../../shared/coverage.ts";
import { seatName } from "../../shared/schedule.ts";
import { list } from "../../shared/text.ts";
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
  "other side": {
    icon: "swap", mark: "framed", words: "with the wrong alliance",
    says: ({ seat, team, reports: [report] }) => [
      "The report says " + seatName(report!.seat!) + ", the schedule has " + team + " at " + seatName(seat),
      "It counts for this robot. An admin can correct the seat in the report.",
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
      const { savedAt } = report!, saved = savedAt && (scout ? "saved " : "Saved ") + timeOf(savedAt, asOf); // what is made up has no time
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
