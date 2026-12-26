// What a result screen says besides its tiles: how old the numbers are, how many reports are still missing in them, and, when there is
// nothing to see, why that is so and what to do.
import type { Coverage } from "../../shared/coverage.ts";
import { matchName, seatName, seatOf } from "../../shared/schedule.ts";
import { count } from "../../shared/text.ts";
import { noEvent } from "../common/lookup.ts";
import { ago, clockOf, dayOf, moment } from "../common/times.ts";
import { online } from "../phone/bundle.ts";
import { askedAt, results, serverTime, trouble } from "./data.ts";

const FIRST = "No reports yet. Save the first one on the Scout screen, and it shows up here.";
/**
 * "Updated 2 minutes ago. 14 reports are not in yet." Without signal the time says more than an age, because it stays true.
 * On the page of a team it speaks of the time alone: 14 is about the whole event, and the head says already what this team lacks.
 */
export function stateOf(coverage: Coverage | null, team: string): string {
  if (!askedAt.value) return "";
  const { event, rows } = results.value, at = new Date(askedAt.value), isToday = dayOf(at) === dayOf(new Date(serverTime.value));
  const from = "These numbers are from " + (isToday ? clockOf(at) : moment(askedAt.value, serverTime.value)) + ".";
  const problem = online.value ? trouble.value : "No signal.", missing = coverage?.notIn.length;
  return [
    event?.practice && "Practice event.",
    problem ? problem + " " + from : "Updated " + ago(askedAt.value, serverTime.value) + ".",
    !team && (missing ? count(missing, "report is", "reports are") + " not in yet." : !rows.length && FIRST),
  ].filter(Boolean).join(" ");
}

/** Why a screen about this team, or about all when it is empty, cannot show its tiles. An empty text when it can. */
export function whyNothing(team: string, coverage: Coverage | null): string {
  const { event, teams, questions, rows, told } = results.value;
  if (!event) return noEvent.value;
  if (!askedAt.value) return trouble.value ? "There are no results on this phone yet. " + trouble.value : "Getting the reports.";
  if (!team) return ""; // before the first report the tiles can still say who watches which robot, and what is on a phone
  if (event.teams.length && !teams.some(({ number }) => number === team))
    return "There is no team " + team + " at this event. Check the number.";
  if (rows.some(row => row.team === team) || questions.some(q => told(team, q).length)) return ""; // a ranking names it in its answers
  const over = coverage?.matches.slice(0, coverage.played).map(({ key }) => key) ?? []; // some of them may not be in the schedule
  const next = event.matches.find(match => !over.includes(match.key) && seatOf(match, team)), seat = next && seatOf(next, team);
  const place = seat && matchName(next.key, true) + ", where it plays as " + seatName(seat);
  return "Nobody has reported " + team + " yet. " + (place ? "Watch it in " + place + "." : "Look at it in the pits.");
}
