// One event day on one phone, in the app as it is installed: no signal, a dead battery, a correction, and everything arrives once.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { chipSays, countAndSave, join, named, open, press, reportsBy, scoutNext, settled, shows, title } from "../help/screens/scout.ts";
import { killablePhone, stage } from "../help/screens/stage.ts";
import { untilTyped } from "../help/screens/storage.ts";

const here = stage({ port: 5342 }), chrome = killablePhone(here.problems);
/** While the storage is locked, the app says so in the console and goes on trying. The last test is about that. */
const isLock = (problem: string) => problem.startsWith("The storage does not open yet.");
after(() => assert.deepEqual(here.problems.filter(problem => !isLock(problem)), []));

const TELEOP = "Teleop cycles, add one", TELEOP_ID = "q_c7dba2f1fc3d";
const tap = async (page: Page, times: number) => {
  for (let n = 0; n < times; n++) await page.getByRole("button", { name: TELEOP }).click();
};

test("three matches with signal, two without, a killed browser and a correction: every report arrives exactly once", async () => {
  let page = await chrome.start();
  await join(page, here.url, "Avery");
  await press(page, /^My reports/);
  await page.locator("li", { hasText: "App stored on this phone" }).getByText("is done").waitFor({ state: "attached" });
  await press(page, "Scout");
  await press(page, /^Q9 9978/);
  await countAndSave(page, 1);
  await scoutNext(page, 2);
  await scoutNext(page, 3);
  await chipSays(page, "All sent");
  await chrome.close();

  await here.goDown();
  page = await chrome.start();
  await open(page, here.url);
  await title(page, "Hi, Avery");
  await chipSays(page, "No signal");
  await scoutNext(page, 4);
  await shows(page, ".said", "Saved on this phone. It sends itself when there is signal.");
  await chipSays(page, "1 waiting");
  await press(page, "Start scouting");
  await tap(page, 2);
  await press(page, "Next: Finish");
  await page.getByRole("textbox", { name: "Comments" }).fill("Tipped over near the end");
  await untilTyped(page, "Tipped over near the end");
  await chrome.kill();

  page = await chrome.start();
  await open(page, here.url);
  await title(page, "Match, Finish");
  await shows(page, ".rests > .bumper", /9986 Wild Rice Q13 Red 2/);
  assert.equal(await page.getByRole("textbox", { name: "Comments" }).inputValue(), "Tipped over near the end");
  await press(page, "Match");
  await shows(page, ".undo small", "Teleop cycles 2");
  await tap(page, 3);
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await press(page, "Correct this report");
  await tap(page, 9);
  await press(page, "Next: Finish");
  await press(page, "Save change");
  await shows(page, "[aria-label='Not finished'], .list > .words", /^Everything/);
  await settled(page);

  await here.comeBack();
  await chipSays(page, "All sent");
  const reports = (await reportsBy(here, "Avery")).sort((a, b) => Number(a.match!.slice(2)) - Number(b.match!.slice(2)));
  assert.deepEqual(reports.map(r => [r.match, r.answers[TELEOP_ID], r.revision]), [
    ["qm9", 10, 2], ["qm10", 2, 1], ["qm11", 3, 1], ["qm12", 4, 1], ["qm13", 5, 1],
  ]);
  assert.equal(reports[4]!.answers.q_070edfe5ee0f, "Tipped over near the end");
  assert.equal((await here.db.query("select id from app.set_aside")).length, 0);
  await named(page, /^Q13 Red 2/).waitFor();
});

test("while the storage is still locked after a crash the app says so, and goes on as soon as it opens", async () => {
  const page = await here.phone();
  await join(page, here.url, "Blake");
  await page.addInitScript(() => {
    const real = IDBFactory.prototype.open, until = Date.now() + 6000;
    IDBFactory.prototype.open = function (...args) {
      if (Date.now() < until) throw new DOMException("Internal error opening backing store for indexedDB.open.", "UnknownError");
      return real.apply(this, args);
    };
  });
  await page.reload({ waitUntil: "commit" });
  await shows(page, "[role=status]", "The app is opening");
  await shows(page, "[role=status]", /^The storage of this phone is not open yet\. After a crash that can take a minute\./);
  await title(page, "Hi, Blake");
  await page.context().close();
});
