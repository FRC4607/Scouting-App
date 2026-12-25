// What Setup says about an event.
import { count } from "../../shared/text.ts";
import type { EventInfo } from "../../shared/types.ts";

/** "18 teams and 27 matches" */
export const sizeOf = ({ teams, matches }: Pick<EventInfo, "teams" | "matches">): string =>
  count(teams.length, "team") + " and " + count(matches.length, "match", "matches");

/** Practice events are marked, unless their name says it already. */
export const isMarked = ({ name, practice }: Pick<EventInfo, "name" | "practice">): boolean => practice && !/practice/i.test(name);
