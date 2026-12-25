// What the tests of the result screens share: reports from other phones, and reading what stands on a screen.
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { keepReport } from "../../../src/server/db/reports.ts";
import { liveDesigns } from "../../../src/server/db/designs.ts";
import { questionsOf, startAnswers } from "../../../src/shared/form.ts";
import { hashOf, uuid } from "../../../src/shared/text.ts";
import type { Answer, FormDoc, Report, Version } from "../../../src/shared/types.ts";
import type { Stage } from "./stage.ts";

/* ---------- reports ---------- */

/**
 * As if another phone had sent it. The answers go by the names of their columns. Everything else was asked and left as it was at the start,
 * and a robot that did not play has only the answers that are named.
 */
export async function send(here: Stage, columns: Record<string, Answer>, more: Partial<Report> = {}, slug = "match"): Promise<Report> {
  const design = (await liveDesigns(here.db)).find(design => design.slug === slug)!, version = design.live as Version<FormDoc>;
  const idOf = (column: string) => questionsOf(version.doc).find(question => question.column === column)!.id;
  const named = Object.fromEntries(Object.entries(columns).map(([column, answer]) => [idOf(column), answer]));
  const at = new Date().toISOString();
  const report: Report = {
    id: uuid(), form: design.id, version: version.id, revision: 1, event: "2027demo", match: null, team: null, seat: null, scout: "Noor",
    outcome: "played", untapped: [], startedAt: at, savedAt: at, ...more,
    answers: more.outcome === "no_show" ? named : { ...startAnswers(version.doc), ...named },
  };
  await keep(here, report);
  return report;
}
/** The scout has corrected it, or takes it back. */
export async function correct(here: Stage, report: Report, change: Partial<Report>): Promise<Report> {
  const next = { ...report, ...change, revision: report.revision + 1 };
  await keep(here, next);
  return next;
}
async function keep(here: Stage, report: Report): Promise<void> {
  const answer = await keepReport(here.db, "other phones", { report, hash: await hashOf(report), clockOff: 0 });
  if (typeof answer === "string") throw new Error(answer);
}

/* ---------- on the screen ---------- */

/** What stands in each of these places, in one line. */
export const lines = (page: Page, places: string): Promise<string[]> =>
  page.locator(places).evaluateAll(all => (all as HTMLElement[]).map(one => one.innerText.replace(/\s+/g, " ").trim()));

/** Waits until exactly these lines stand there. A phone shows what it has first, and what is new a moment later. */
export async function until(page: Page, places: string, wanted: string[]): Promise<void> {
  for (const end = Date.now() + 20_000; Date.now() < end; await page.waitForTimeout(40))
    if ((await lines(page, places)).join("\n") === wanted.join("\n")) return;
  assert.deepEqual(await lines(page, places), wanted);
}
