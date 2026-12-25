// The app on the phone: it opens without signal, a wrong file never gets in, and a new version waits for a tap.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Page } from "playwright-core";
import { allSent, look, open, openPage, save, start, tap, until } from "../help/phone/scout.ts";
import { stage } from "../help/phone/stage.ts";

const here = stage(5325, "allow"), { begin, fresh } = here;
const release = (page: Page) => page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="release"]')!.content);
/** The scout looks at another app and comes back. That is when this one looks for updates. */
const comeBack = (page: Page) => page.evaluate(() => void document.dispatchEvent(new Event("visibilitychange")));
/** Resolves when the browser has decided about the version it was loading. */
const decided = (page: Page) => page.evaluate(async () => {
  const registration = (await navigator.serviceWorker.getRegistration())!;
  await registration.update().catch(() => {});
  await window.phone.hands.until(() => !registration.installing);
});
/** Lets the tests start from release 1 with nothing in the way. */
afterEach(() => {
  here.site.release("1");
  here.site.blocked.clear();
  here.site.slow.clear();
  here.site.down = false;
});
/** Resolves when this window shows this release. */
const shows = (page: Page, mark: string) => page.waitForFunction(
  mark => document.querySelector<HTMLMetaElement>('meta[name="release"]')?.content === mark, mark);

test("after one visit the app opens without signal, at every address", async () => {
  const { page, phone, address, world } = await begin();
  await until(page, () => window.phone.ready.value.app);
  const id = await start(page);
  await tap(page, id, "q_auto", 3);
  here.site.down = true;
  world.trick = () => "cut";
  await page.reload();
  assert.equal((await open(page, id)).draft.answers.q_auto, 3);
  const other = await openPage(phone, address + "/form/" + id + "?page=2");
  assert.equal(await other.evaluate(() => window.phone.path.value), "/form/" + id);
  assert.equal(await other.evaluate(() => window.phone.session.value), "ready");
  assert.ok(await other.evaluate(() => fetch("/icons/icon-192.png").then(r => r.ok)));
});

test("the server is always asked itself: nothing under /api or /export comes from the phone", async () => {
  const { page, world } = await begin();
  await until(page, () => window.phone.ready.value.app);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready" && !!navigator.serviceWorker.controller);
  const before = world.calls.length;
  assert.equal(await page.evaluate(() => fetch("/api/photos/nothing").then(r => r.status)), 404);
  assert.ok(world.calls.length > before);
  const answers = await page.evaluate(async () => {
    const text = async (path: string) => (await fetch(path)).text();
    return { table: await text("/export/match.csv"), file: await text("/missing.css"), page: await text("/teams") };
  });
  assert.deepEqual([answers.table, answers.file], ['{"error":"Not here"}', '{"error":"Not here"}']);
  assert.match(answers.page, /<!doctype html>/i);
});

test("a file that a network filter has replaced never gets onto the phone, whichever file it is", async () => {
  const { page, address, phone } = await begin();
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  const names = here.site.names(), script = names.find(n => n.endsWith(".js"))!;
  for (const blocked of [["/index.html"], [script], ["/icons/icon-192.png"], names]) {
    here.site.blocked = new Set(blocked);
    await decided(page);
    assert.equal(await page.evaluate(() => window.phone.updateReady.value), false, blocked.join());
    here.site.down = true;
    const again = await openPage(phone, address);
    assert.equal(await release(again), "1", "the app that was here goes on, " + blocked.join());
    await again.close();
    here.site.down = false;
  }
  here.site.blocked.clear();
  await decided(page);
  await until(page, () => window.phone.updateReady.value);
  await page.evaluate(() => window.phone.updateNow());
  await shows(page, "2");
});

test("a filter page in place of the service worker changes nothing", async () => {
  const { page } = await begin();
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  here.site.blocked.add("/sw.js");
  await decided(page);
  await page.reload();
  assert.equal(await release(page), "1");
  assert.equal(await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!r?.active)), true);
});

test("a first visit behind a filter does not claim that the app is stored, and the next try works", async () => {
  const { phone, address } = await fresh();
  here.site.blocked.add("/icons/icon-512.png");
  const page = await openPage(phone, address);
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.phone.ready.value.app), false);
  here.site.blocked.clear();
  await comeBack(page);
  await until(page, () => window.phone.ready.value.app);
});

test("a new version waits already during the very first visit", async () => {
  const { page, phone, address } = await begin();
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  await comeBack(page);
  await until(page, () => window.phone.updateReady.value);
  assert.equal(await release(await openPage(phone, address)), "1");
});

test("a new version waits, also over a reload, and never reloads an open form in another window", async () => {
  const { page: first, phone, address, world } = await begin();
  await until(first, () => window.phone.ready.value.app);
  const form = await openPage(phone, address), id = await start(form);
  await form.evaluate(() => { document.title = "still the same page"; });
  await tap(form, id, "q_auto", 3);

  here.site.release("2");
  await comeBack(first);
  await until(first, () => window.phone.updateReady.value);
  await first.reload();
  assert.equal(await release(first), "1", "it waits for a tap");
  await until(first, () => window.phone.updateReady.value);
  await first.evaluate(() => window.phone.updateNow());
  await shows(first, "2");

  assert.deepEqual([await form.title(), await release(form)], ["still the same page", "1"]);
  await tap(form, id, "q_auto", 4);
  await save(form, id);
  assert.equal((await look(form, id)).report!.answers.q_auto, 4);
  await allSent(form);
  assert.equal(world.reports.size, 1);
  await until(form, () => window.phone.updateReady.value);
  await form.evaluate(() => window.phone.updateNow());
  await shows(form, "2");
  assert.equal(await form.evaluate(() => window.phone.updateReady.value), false);
});

test("somebody who has gone on to a form after the tap on Update is not reloaded, and gets the new version with the next tap", async () => {
  const { page } = await begin();
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  await comeBack(page);
  await until(page, () => window.phone.updateReady.value);
  await page.evaluate(async () => {
    const { waiting } = (await navigator.serviceWorker.getRegistration())!;
    void window.phone.updateNow();
    window.phone.go("/form/a");
    await window.phone.hands.until(() => waiting!.state === "activated");
  });
  await page.waitForTimeout(500);
  assert.equal(await release(page), "1");
  assert.deepEqual(await page.evaluate(() => [window.phone.updateReady.value, window.phone.updating.value]), [true, false]);
  await page.evaluate(() => { window.phone.go("/"); void window.phone.updateNow(); });
  await shows(page, "2");
});

test("a tap on Update while the next version is still loading does not take that one apart", async () => {
  const { page, phone, address } = await begin(), slow = Promise.withResolvers<void>();
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  await comeBack(page);
  await until(page, () => window.phone.updateReady.value);
  here.site.release("3");
  here.site.slow.set("/icons/icon-512.png", slow.promise);
  await page.evaluate(async () => {
    const registration = (await navigator.serviceWorker.getRegistration())!;
    void registration.update().catch(() => {});
    await window.phone.hands.until(() => !!registration.installing);
    window.phone.updateNow();
  });
  await shows(page, "2");
  slow.resolve();
  await until(page, () => window.phone.updateReady.value);
  here.site.down = true; // all of its files must be here already
  await page.evaluate(() => window.phone.updateNow());
  await shows(page, "3");
  assert.equal(await release(await openPage(phone, address)), "3");
});

test("files that the browser has lost are stored again at the next visit with signal", async () => {
  const { page, phone, address } = await begin();
  await until(page, () => window.phone.ready.value.app);
  await page.evaluate(async () => { for (const name of await caches.keys()) await caches.delete(name); });
  await page.reload();
  await page.waitForFunction(async () => (await caches.match("/icons/icon-512.png")) !== undefined, null, { timeout: 10_000 });
  here.site.down = true;
  assert.equal(await release(await openPage(phone, address)), "1");
});

test("an app that is always in front looks for new versions by itself", async () => {
  const { page } = await begin("?quiet=200");
  await until(page, () => window.phone.ready.value.app);
  here.site.release("2");
  await until(page, () => window.phone.updateReady.value);
});

test("the server can see which version of the app a phone runs", async () => {
  const { page, world } = await begin();
  await allSent(page);
  assert.equal(world.hellos.at(-1)!.app, here.site.build);
  assert.ok(world.hellos.at(-1)!.draws.includes("counter"));
});
