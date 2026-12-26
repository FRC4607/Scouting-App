// What an admin has corrected in a report of this phone. Without a word about it the results would contradict what its scout has saved, and
// it would look as if the report had never arrived.
import type { ReportFile } from "../../shared/api.ts";
import { list } from "../../shared/text.ts";
import type { FormDoc, Report } from "../../shared/types.ts";
import { find } from "../phone/entries.ts";
import { isSent } from "../phone/states.ts";
import { wordsFor } from "../reports/words.ts";
import { askedAt, refreshResults, results } from "../results/data.ts";

/** They come with the results, and those are up to five minutes old. */
export const lookForCorrections = refreshResults;

/** "An admin changed Teleop cycles from 6 to 7. The results use that." Empty when nobody has, or when this phone cannot tell. */
export function correctedIn(report: Report, doc: FormDoc): string {
  const entry = find(report.id), row = results.value.rows.find(({ id }) => id === report.id);
  // Results from before the last save still have what the scout has said before, and that was no admin.
  const isNew = entry && isSent(entry) && Date.parse(askedAt.value ?? "") > Date.parse(entry.sent!.at ?? "");
  if (!row || !isNew) return "";
  // An answer that does not fit is left out of the results too. So one that is missing there says nothing about admins.
  const given = Object.entries(row.answers).filter(([, answer]) => answer !== null), { match, team, seat, outcome } = row;
  const now: Report = { ...report, match, team, seat, outcome, answers: { ...report.answers, ...Object.fromEntries(given) } };
  const news = wordsFor({ sent: report, version: { doc } } as ReportFile, []).news(now, report);
  return news.length ? "An admin " + list(news) + ". The results use that." : "";
}
