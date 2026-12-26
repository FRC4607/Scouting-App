// What Setup says about an event, and about a form, a result screen or the look.
import type { Status } from "../../shared/api.ts";
import { count, isSame, list } from "../../shared/text.ts";
import type { EventInfo } from "../../shared/types.ts";
import { ago, moment } from "../common/times.ts";

/** "18 teams and 27 matches" */
export const sizeOf = ({ teams, matches }: Pick<EventInfo, "teams" | "matches">): string =>
  count(teams.length, "team") + " and " + count(matches.length, "match", "matches");

/** Practice events are marked, unless their name says it already. */
export const isMarked = ({ name, practice }: Pick<EventInfo, "name" | "practice">): boolean => practice && !/practice/i.test(name);

/* ---------- forms, result screens and the look ---------- */

export type Design = Status["designs"][number];

/** Nobody has published this version, see src/server/start.ts. */
export const isFromApp = ({ by }: { by: string }): boolean => by === "First start";
/** What is live, and who has published it when. */
export function stateOf({ live, versions }: Design, now: number): string {
  if (!live) return versions ? "A phone has brought it back after a backup was put back" : "Never published, so no phone has it";
  return "Version " + live.number + (isFromApp(live) ? ", as it came with the app" : " by " + live.by + ", " + moment(live.at, now));
}

/** "Team page has 5 tiles and Event board has 1 tile about questions that nobody is asked any more." Empty when no screen has any. */
export const gapsIn = (screens: Pick<Design, "title" | "gaps">[]): string => {
  const those = screens.filter(({ gaps }) => gaps).map(({ title, gaps }) => title + " has " + count(gaps, "tile"));
  return those.length ? list(those) + " about questions that nobody is asked any more." : "";
};

/** What somebody should know about it. */
export const notesOn = (design: Design): string => {
  const { live, changes, isAway, hasNewer, kind } = design;
  return [
    live && changes && count(changes, "change is", "changes are") + " not published.",
    live && isAway && "Not on the phones." + (kind === "form" ? " Its reports stay." : ""),
    hasNewer && "A phone has brought back a newer version. It stands in the editor, under History.",
    gapsIn([design]),
  ].filter(Boolean).join(" ");
};

const isOnPhones = ({ live, isAway }: Design) => live && !isAway;
/** Scouts get the first form about a robot and the first screen about all teams without looking for them. */
export function placeOf(design: Design, all: Design[]): string {
  const { about } = design, first = all.find(one => one.about === about && isOnPhones(one))!;
  if (!isOnPhones(design)) return "";
  if (about === "event") return first === design ? "Results opens this screen." : ""; // the others are tabs beside it
  if (about !== "robot") return "";
  return first === design ? "Start scouting opens this form."
    : "Start scouting opens " + first.title + ", because it stands above this one. Scouts find this one on a card below.";
}

/** Whose work it is that would go with something that was never published. */
export const workOn = ({ draft }: Design, me: string, now: number): string =>
  (draft ? (isSame(draft.by, me) ? "You have" : draft.by + " has") + " worked on it, the last time " + ago(draft.at, now) + "." : "");
