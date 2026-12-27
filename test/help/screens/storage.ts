// The storage of a phone, read and changed behind the back of the app: what a browser does on its own, or a long day.
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Entry } from "../../../src/app/phone/entries.ts";
import type { Bundle } from "../../../src/shared/api.ts";
import { hashOf, uuid } from "../../../src/shared/text.ts";
import type { Seat } from "../../../src/shared/types.ts";

interface Disk {
  reports: Entry[];
  open: string | undefined; // the report that comes up again after a crash
  seat: Seat | undefined; // the robot the scout has picked
  forms: Record<string, number>; // which version of every form, by its short name
  results: boolean; // the reports of all other phones are here too
}
const diskOf = (page: Page): Promise<Disk> => page.evaluate(() => new Promise<Disk>((done, failed) => {
  const asked = indexedDB.open("scouting");
  asked.onsuccess = () => {
    const work = asked.result.transaction(["reports", "kv"]), kv = work.objectStore("kv");
    const reports = work.objectStore("reports").getAll(), open = kv.get("open"), choice = kv.get("seat"), stored = kv.get("bundle");
    const results = kv.getKey("results");
    work.oncomplete = () => {
      asked.result.close();
      const designs = (stored.result as { bundle: Bundle }).bundle.designs;
      const forms = Object.fromEntries(designs.map(form => [form.slug, form.live.number]));
      done({ reports: reports.result, open: open.result, seat: choice.result?.seat, forms, results: results.result !== undefined });
    };
    work.onabort = failed;
  };
}));

/** Waits until the storage is like this. Whatever ends the app after that takes nothing away. */
export async function untilStored(page: Page, isSo: (disk: Disk) => boolean): Promise<void> {
  for (const end = Date.now() + 60_000; !isSo(await diskOf(page)); await new Promise(done => setTimeout(done, 20)))
    assert.ok(Date.now() < end, "this never got into the storage of the phone");
}
/** Waits until these words are in a form that is open. */
export const untilTyped = (page: Page, words: string): Promise<void> =>
  untilStored(page, ({ reports }) => reports.some(({ draft }) => Object.values(draft?.answers ?? {}).includes(words)));

/** Puts these reports in and takes this photo out. The app sees it after a reload. */
const change = (page: Page, reports: Entry[], photo: string | null = null): Promise<void> =>
  page.evaluate(([reports, photo]) => new Promise<void>((done, failed) => {
    const asked = indexedDB.open("scouting");
    asked.onsuccess = () => {
      const work = asked.result.transaction(["reports", "photos"], "readwrite");
      for (const entry of reports) work.objectStore("reports").put(entry, entry.id);
      if (photo) work.objectStore("photos").delete(photo);
      work.oncomplete = () => { asked.result.close(); done(); };
      work.onabort = failed;
    };
  }), [reports, photo] as const);

/** The browser has thrown away the picture for this question. */
export async function losePhoto(page: Page, label: string): Promise<void> {
  const photo = (await diskOf(page)).reports.flatMap(entry => entry.photos).find(photo => photo.label === label);
  await change(page, [], photo!.id);
}

/** The only report of a phone once more for this many later matches, from Q21 on. None of them is sent yet. */
export async function repeatReport(page: Page, times: number): Promise<void> {
  const [entry] = (await diskOf(page)).reports;
  await change(page, await Promise.all(Array.from({ length: times }, async (_, n) => {
    const id = uuid(), report = { ...entry!.report!, id, match: "qm" + (21 + n) };
    return { ...entry!, id, order: entry!.order + 1 + n, report, hash: await hashOf(report), sent: null };
  })));
}
