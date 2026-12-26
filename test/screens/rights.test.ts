// Devices of admins: what they show, and that nothing of it is left when the rights end, with or without signal.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { makeInvite } from "../../src/server/db/people.ts";
import { send } from "../help/screens/results.ts";
import {
  begin, chipSays, countAndSave, isThere, lookAtServer, named, open, press, reportsBy, shows, storeApp, tap, TELEOP, title, undo, watch,
} from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

const BOARD = "/results/board", NAMES = ["Jonah", "Priya", "Theo", "Noor"]; // of the plan, and the one who has written a comment
/** The board is there, with the names of others or without any. */
async function boardHas(page: Page, names: string[]): Promise<void> {
  await page.getByText("Tips over when it is hit").waitFor();
  const seen = async () => { const all = await page.locator("main").innerText(); return NAMES.filter(name => all.includes(name)); };
  for (const end = Date.now() + 20_000; Date.now() < end && (await seen()).join() !== names.join();) await page.waitForTimeout(50);
  assert.deepEqual(await seen(), names);
  for (const tool of ["Setup", "Edit this screen"]) assert.equal(await isThere(page, tool), names.length > 0, tool);
}

/** A shared tablet with the rights of an admin for two hours. The app and the reports of all others are stored on it. */
async function lentTablet() {
  const { page, name, end } = await begin(here, { more: { viewport: { width: 820, height: 1180 } } });
  await here.db.query("delete from app.reports where scout = 'Noor'");
  await send(here, { comments: "Tips over when it is hit" }, { match: "qm6", team: "9971", seat: "red1", scout: "Noor" });
  await storeApp(page);
  const lend = async () => {
    await here.db.query("update app.devices set admin_until = now() + interval '2 hours' where name = $1", [name]);
    await lookAtServer(page);
    await named(page, "Setup").waitFor();
  };
  await lend();
  await open(page, here.url + BOARD);
  await boardHas(page, NAMES);
  const isLent = async () => (await here.db.query("select admin_until from app.devices where name = $1", [name]))[0]!.admin_until !== null;
  return { page, end, lend, isLent };
}

/** A device that was opened with a personal link. */
async function adminDevice(name: string) {
  const page = await here.phone();
  await open(page, here.url + "/open#" + (await makeInvite(here.db, name)));
  await page.fill("[name=name]", name);
  await press(page, "Join");
  await press(page, "Go to Setup");
  return { page, end: () => page.context().close() };
}

test("while an admin looks at the reports of everybody or at the guide, the bar marks Setup, because both are parts of it", async () => {
  const { page, end } = await adminDevice("Hanna");
  for (const address of ["/setup", "/reports", "/reports/one", "/guide"]) {
    await open(page, here.url + address);
    assert.deepEqual(await page.locator(".bar [aria-current]").allInnerTexts(), ["Setup"], address);
  }
  await end();
});

/* ---------- when the rights end ---------- */

test("when the two hours of a shared tablet are over, it is one of a scout again, also without signal and after a restart", async () => {
  const { page, end } = await lentTablet();
  await here.goDown();
  try {
    await page.clock.install();
    await page.clock.fastForward("02:01:00");
    await boardHas(page, []);
    assert.equal(await page.getByText("Admin until").count(), 0);
    await page.clock.setFixedTime(Date.now() + 121 * 60_000);
    await page.reload();
    await boardHas(page, []);
    await open(page, here.url + "/setup");
    await title(page, /^Hi, /);
  } finally {
    await here.comeBack();
  }
  await end();
});

test("End it now works at once without signal, the server hears of it later, and rights that are lent after that count", async () => {
  const { page, end, lend, isLent } = await lentTablet();
  await here.goDown();
  try {
    await press(page, "End it now");
    await title(page, /^Hi, /);
    assert.equal(await isThere(page, "Setup"), false);
    await open(page, here.url + BOARD);
    await boardHas(page, []);
    assert.equal(await isLent(), true);
  } finally {
    await here.comeBack();
  }
  await lookAtServer(page);
  for (const end = Date.now() + 20_000; Date.now() < end && await isLent();) await page.waitForTimeout(50);
  assert.equal(await isLent(), false);
  assert.equal(await isThere(page, "Setup"), false);
  await lend();
  await end();
});

test("End it now leaves an open form open, because it is right below the button for the next page and a match does not wait", async () => {
  const { page, end } = await lentTablet();
  await press(page, "Scout");
  await press(page, /^Q9 /);
  await tap(page, TELEOP);
  await press(page, "End it now");
  await page.getByText("Admin until").waitFor({ state: "detached" });
  await undo(page, "Teleop cycles 1");
  await countAndSave(page, 2);
  await shows(page, ".said", /^Saved/);
  await end();
});

test("a removed device has no names and no tools of an admin, also after a restart without signal, and keeps its reports", async () => {
  const { page, end } = await adminDevice("Lena");
  await storeApp(page);
  await open(page, here.url + BOARD);
  await boardHas(page, NAMES);
  await here.db.query("delete from app.devices where name = 'Lena'");
  await lookAtServer(page);
  await chipSays(page, "Join again to send");
  await boardHas(page, []);
  await press(page, "Scout");
  await watch(page, "Red 2");
  await press(page, /^Q9 /);
  await countAndSave(page, 2);
  await here.goDown();
  try {
    await open(page, here.url + BOARD);
    await boardHas(page, []);
    await chipSays(page, "1 waiting");
  } finally {
    await here.comeBack();
  }
  await press(page, /^My reports/);
  await page.fill("[name=code]", "DEMO-DEMO");
  await press(page, "Join again");
  await chipSays(page, "All sent");
  assert.equal((await reportsBy(here, "Lena")).length, 1);
  await end();
});
