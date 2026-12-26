// What the list says about a report, and which ones somebody means who types into the box above it.
import type { ReportLine } from "../../shared/api.ts";
import { matchName } from "../../shared/schedule.ts";
import { count, list } from "../../shared/text.ts";
import { matchKey, teamFrom } from "../common/typed.ts";

/** An answer that does not fit counts as left empty, and a correction that the scout has contradicted waits for a decision. */
export const needsLook = ({ counted, unfit, asks }: ReportLine): boolean => counted && unfit + asks > 0;

const isShared = (a: string | null, b: string | null): boolean => a !== null && a === b;
/** Other reports about the same robot in the same match. One of the scouts may have typed a wrong number or picked a wrong seat. */
const twinsOf = (line: ReportLine, all: ReportLine[]): ReportLine[] => all.filter(other =>
  other.id !== line.id && other.counted && line.counted && other.form === line.form && isShared(other.match, line.match)
  && (isShared(other.team, line.team) || isShared(other.seat, line.seat)));

/** What is special about a report, the most important first, as one sentence. Only the first part can begin with the name of the scout. */
export function marksOf(line: ReportLine, all: ReportLine[]): string {
  const { scout, counted, takenBack, outcome, fixes, unfit, asks } = line, twins = new Set(twinsOf(line, all).map(other => other.scout));
  const corrections = fixes - Number(counted === takenBack); // somebody has decided whether it counts, and that has words of its own
  const marks = [
    asks && scout + " has changed what was corrected",
    unfit && count(unfit, "answer does not fit", "answers do not fit"),
    takenBack ? "Taken back by " + scout + (counted ? ", but it counts" : "") : !counted && "Left out",
    outcome === "no_show" && "Did not play",
    twins.size && "Also reported by " + list([...twins]),
    corrections && count(corrections, "correction"),
  ].filter(Boolean) as string[];
  return marks.map((mark, n) => (n ? mark[0]!.toLowerCase() + mark.slice(1) : mark)).join(", ");
}

/** With the name of the team and the title of the form. */
export interface NamedLine extends ReportLine {
  name: string;
  title: string;
}
/** People type a team, a scout, a match in any way, a robot, a form, or several of these. */
export function isMeant(line: NamedLine, typed: string): boolean {
  const text = typed.trim().toLowerCase().replace(/\b(red|blue) (?=\d)/g, "$1"), words = text.split(/\s+/); // "Red 2" is one word
  return fits(line, text) || (words.length > 1 && words.every(word => fits(line, word)));
}
function fits({ match, seat, team, name, scout, title }: NamedLine, text: string): boolean {
  const key = matchKey(text);
  // Q1 is one match. As long as it is not a whole match yet, such as Q or semi, it is the beginning of many.
  if (match && (key ? match === key : matchName(match).toLowerCase().startsWith(text))) return true;
  if (team?.startsWith(teamFrom(text)) || seat?.startsWith(text)) return true;
  return [name, scout, title].some(words => words.toLowerCase().includes(text));
}
