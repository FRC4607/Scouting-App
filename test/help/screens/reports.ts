// Reports as phones send them, for the screens on which admins read and correct them.
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Bundle, Receipt } from "../../../src/shared/api.ts";
import { startAnswers } from "../../../src/shared/form.ts";
import { hashOf, uuid } from "../../../src/shared/text.ts";
import type { Answer, Fix, FixField, FormDoc, Report } from "../../../src/shared/types.ts";
import { itemByColumn } from "../app.ts";
import { open } from "./scout.ts";
import type { setup } from "./setup.ts";

type Columns = Record<string, Answer>; // answers by the names of their columns

/** The phone of a scout. It sends what it is told to, at once. */
export async function phoneOf(here: ReturnType<typeof setup>, name: string) {
  const call = await here.scout(name, 0, { sameName: true }), { designs } = (await call("GET", "/api/bundle")) as Bundle;
  const send = async (report: Report): Promise<Report> => {
    const { id, aside } = (await call("PUT", "/api/reports/" + report.id, { report, hash: await hashOf(report), clock: new Date().toISOString() })) as Receipt;
    assert.deepEqual([id, aside], [report.id, undefined]);
    return report;
  };
  /** A report about Red 2 in Q9, with everything else as in more. */
  const report = (columns: Columns = {}, more: Partial<Report> = {}, slug = "match"): Report => {
    const { id: form, live } = designs.find(design => design.slug === slug)!, doc = live.doc as FormDoc, now = new Date().toISOString();
    const answers = { ...startAnswers(doc), ...Object.fromEntries(Object.entries(columns).map(([column, answer]) => [itemByColumn(doc, column).id, answer])) };
    return {
      id: uuid(), form, version: live.id, revision: 1, event: "2027demo", match: "qm9", team: "9978", seat: "red2", scout: name, outcome: "played",
      answers, untapped: [], startedAt: now, savedAt: now, ...more,
    };
  };
  return {
    call, send, report,
    save: (columns?: Columns, more?: Partial<Report>, slug?: string) => send(report(columns, more, slug)),
    /** The same report once more, with other answers. */
    correct: (before: Report, columns: Columns, more: Partial<Report> = {}) => {
      const { live } = designs.find(({ id }) => id === before.form)!;
      const changed = Object.fromEntries(Object.entries(columns).map(([column, answer]) => [itemByColumn(live.doc as FormDoc, column).id, answer]));
      return send({ ...before, revision: before.revision + 1, answers: { ...before.answers, ...changed }, savedAt: new Date().toISOString(), ...more });
    },
  };
}
export const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();

/** An admin whose page this is corrects something on another device. */
export const fixAs = (page: Page, report: Report, field: FixField, value: Answer, was: Answer): Promise<Fix> =>
  page.evaluate(fix => fetch("/api/admin/fixes/" + fix.id, { method: "PUT", body: JSON.stringify(fix) }).then(answer => answer.json()),
    { id: uuid(), report: report.id, field, value, was, reason: "" });

/** Everything on the page looks at the server again, as after half a minute. */
export const lookAgain = (page: Page): Promise<void> => page.evaluate(() => { dispatchEvent(new Event("online")); });

export const openReports = (page: Page, url: string, id = ""): Promise<void> => open(page, url + "/reports" + (id && "/" + id));
