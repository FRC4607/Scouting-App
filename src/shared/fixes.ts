// Corrections lie beside a report. This lays them over it: on the server for the results, and on the screen of the admin who makes them.
import { isEmpty } from "./answers.ts";
import { canonical } from "./text.ts";
import { PLACES } from "./types.ts";
import type { Answer, Fix, FixedPlace, FixField, Report } from "./types.ts";

interface Counted {
  report: Report; // with every correction applied
  counted: boolean; // false when the scout took it back or an admin left it out
  asks: Fix[]; // the scout changed the same answer after it was corrected, so a person has to choose
}

const isPlace = (field: FixField): field is FixedPlace => (PLACES as readonly string[]).includes(field);
/** What a report says there. A correction names it as was, and that is how the server notices when the scout says something else later. */
export const valueOf = (r: Report, field: FixField): Answer =>
  (field === "counted" ? !r.takenBack : isPlace(field) ? r[field] : r.answers[field.slice(8)] ?? null);

/** Fixes must be given in the order they arrived on the server. The scout's own report is never changed. */
export function withFixes(report: Report, fixes: Fix[]): Counted {
  const latest = new Map(fixes.filter(f => f.report === report.id && !f.undone).map(f => [f.field, f]));
  const out: Counted = { report: { ...report, answers: { ...report.answers } }, counted: !report.takenBack, asks: [] };
  for (const [field, fix] of latest) {
    const now = canonical(valueOf(report, field));
    if (field !== "counted" && now !== canonical(fix.was) && now !== canonical(fix.value)) out.asks.push(fix);
    if (field === "counted") out.counted = fix.value !== false;
    else if (isPlace(field)) Object.assign(out.report, { [field]: fix.value }); // readFix() lets only fitting values through
    else {
      const id = field.slice(8);
      out.report.answers[id] = isEmpty(fix.value) ? null : fix.value;
      out.report.untapped = out.report.untapped.filter(x => x !== id);
    }
  }
  return out;
}
