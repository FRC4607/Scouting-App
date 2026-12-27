// Joining, the forms on the phone, forms this app cannot draw, and when a phone may forget its copies.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrowserContext, Page } from "playwright-core";
import type { Bundle } from "../../src/shared/api.ts";
import type { FormDoc, LookDoc, Version } from "../../src/shared/types.ts";
import { matchForm, pitForm } from "../help/phone/forms.ts";
import {
  allSent, change, eventually, joined, look, openPage, save, scout, scoutPit, sentence, start, tap, until,
} from "../help/phone/scout.ts";
import type { World } from "../help/phone/server.ts";
import { stage } from "../help/phone/stage.ts";

const { begin, fresh } = stage();
const session = (page: Page) => page.evaluate(() => window.phone.session.value);
const refresh = (page: Page) => page.evaluate(() => window.phone.refresh());
const matchVersion = (page: Page) => page.evaluate(() => window.phone.bundle.value!.designs.find(d => d.slug === "match")?.live.number);

/* ---------- joining ---------- */

test("a new phone is asked to join, and is ready after the right code, in any case and without the dash", async () => {
  const { phone, address, world } = await fresh(), page = await openPage(phone, address);
  assert.equal(await session(page), "join");
  assert.match((await sentence(page, () => window.phone.join("WRONG", "Avery")))!, /not the team code/);
  assert.equal(await session(page), "join");
  await page.evaluate(() => window.phone.join("demodemo", "  Avery "));
  assert.equal(await session(page), "ready");
  assert.equal(await page.evaluate(() => window.phone.bundle.value!.me.name), "Avery");
  assert.equal([...world.devices.values()][0]!.name, "Avery");
});

test("a phone that has joined is ready without signal, with its forms, its event and its reports", async () => {
  const { page, world } = await begin(), id = await scout(page, "qm1");
  world.trick = () => "cut";
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  const { forms, matches, kept } = await page.evaluate(() => {
    const { bundle, kept } = window.phone; // at once, because the screens start when the session is ready
    return { forms: bundle.value!.designs.map(d => d.slug), matches: bundle.value!.event!.matches.length, kept: kept.value.map(k => k.id) };
  });
  assert.deepEqual([forms, matches, kept], [["match", "pit"], 40, [id]]);
  const next = await start(page, { match: "qm2", team: "9971", seat: "red1" });
  assert.equal((await look(page, next)).draft!.scout, "Avery");
});

test("another scout takes over without signal, no download brings the old name back, and the server hears of it", async () => {
  const { page, world } = await begin(), name = () => page.evaluate(() => window.phone.bundle.value!.me.name);
  await allSent(page);
  world.trick = () => "cut";
  assert.equal(await sentence(page, () => window.phone.rename("  ")), "Type your first name.");
  await page.evaluate(() => window.phone.rename(" Mia "));
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.equal(await name(), "Mia");
  assert.equal((await look(page, await start(page))).draft!.scout, "Mia");

  world.trick = ({ path }) => (path === "/api/hello" ? "cut" : null);
  await refresh(page); // the server still says Avery
  assert.equal(await name(), "Mia");
  world.trick = () => null;
  await allSent(page);
  assert.deepEqual([[...world.devices.values()][0]!.name, await name()], ["Mia", "Mia"]);
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Theo"));
  assert.equal(await name(), "Theo");
});

test("somebody who joins again under another name keeps that name, and no hello carries the old one", async () => {
  const { page, world } = await begin(), name = () => page.evaluate(() => window.phone.bundle.value!.me.name);
  await allSent(page);
  world.devices.clear();
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text === "Join again to send");
  world.trick = ({ path }) => (path === "/api/bundle" ? "hold" : null); // the download takes longer than the first hello
  world.hellos = [];
  const joining = page.evaluate(() => {
    const { join, send } = window.phone, real = window.fetch;
    window.fetch = async (...asked) => {
      const came = await real(...asked);
      if (asked[0] === "/api/join") { // the browser is signed in now, and the app has not heard of it
        send();
        await new Promise(ok => setTimeout(ok, 500));
      }
      return came;
    };
    return join("DEMO-DEMO", "Mia");
  });
  await eventually(() => world.hellos.length > 0);
  world.trick = () => null;
  world.release();
  await joining;
  await allSent(page);
  assert.deepEqual([await name(), [...world.devices.values()][0]!.name], ["Mia", "Mia"]);
  assert.deepEqual([...new Set(world.hellos.map(hello => hello.name))], ["Mia"]);
  assert.equal((await look(page, await start(page))).draft!.scout, "Mia");
});

test("a new name and a download that come at the same moment both count", async () => {
  const { page, world } = await begin();
  await allSent(page);
  await world.publish("match", { ...matchForm, title: "Match two" });
  world.trick = ({ path }) => (path === "/api/hello" ? "cut" : null); // the server hears of no name here
  const seen = await page.evaluate(async () => {
    const { rename, refresh, bundle } = window.phone, reply = await (await fetch("/api/bundle")).text(), real = window.fetch;
    window.fetch = async () => new Response(reply, { headers: { "content-type": "application/json" } }); // at once
    const seen: string[] = [], look = () => seen.push(bundle.value!.me.name + " " + bundle.value!.designs[0]!.live.number);
    await Promise.all([rename("Mia"), refresh()]);
    look();
    await Promise.all([refresh(), rename("Theo")]);
    look();
    window.fetch = real;
    return seen;
  });
  assert.deepEqual(seen, ["Mia 2", "Theo 2"]);
  world.trick = () => "cut";
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.deepEqual([await page.evaluate(() => window.phone.bundle.value!.me.name), await matchVersion(page)], ["Theo", 2]);
});

/** From now on the storage opens later than the page. Chrome says this while the process of a killed browser still holds it. */
const lockStorage = (phone: BrowserContext, ms: number) => phone.addInitScript(ms => {
  const real = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (...args) {
    if (performance.now() < ms) throw new DOMException("Internal error opening backing store for indexedDB.open.", "UnknownError");
    return real.apply(this, args);
  };
}, ms);
const reportsAndLast = (page: Page) => page.evaluate(() => [window.phone.kept.value.map(k => k.id), window.phone.lastMatch.value]);

test("a storage that does not open yet is no reason to ask a phone to join again, and nothing is forgotten", async () => {
  const { page, phone, address, world } = await begin(), id = await scout(page, "qm7");
  world.trick = () => "cut";
  await lockStorage(phone, 1500);
  const again = await openPage(phone, address + "/?retry=150");
  assert.equal(await session(again), "ready");
  assert.deepEqual(await reportsAndLast(again), [[id], "qm7"]);
});

test("when the storage opens after the app has given up, the phone is ready all the same", async () => {
  const { page, phone, address, world } = await begin(), id = await scout(page, "qm7");
  world.trick = () => "cut";
  await lockStorage(phone, 3000);
  const again = await openPage(phone, address + "/?opening=300&retry=150");
  assert.equal(await session(again), "join");
  await until(again, () => window.phone.session.value === "ready");
  assert.deepEqual(await reportsAndLast(again), [[id], "qm7"]);
});

test("a storage that is busy for a while at the start is no reason either", async () => {
  const { page, phone, address, world } = await begin(), id = await scout(page, "qm1"), other = await phone.newPage();
  world.trick = () => "cut";
  await other.goto(address + "/icons/favicon.png");
  await other.evaluate(() => new Promise<void>(ok => { // keeps the storage to itself for two seconds
    const request = indexedDB.open("scouting"), end = performance.now() + 2000;
    request.onsuccess = () => {
      const drawer = request.result.transaction("reports", "readwrite").objectStore("reports");
      const on = () => { if (performance.now() < end) drawer.count().onsuccess = on; };
      on();
      ok();
    };
  }));
  const again = await openPage(phone, address + "/?storage=300&retry=600");
  assert.equal(await session(again), "ready");
  assert.deepEqual(await again.evaluate(() => window.phone.kept.value.map(k => k.id)), [id]);
});

test("a phone without signal that never joined does not stay on an empty screen", async () => {
  const { phone, address, world } = await fresh();
  world.trick = () => "hold";
  const page = await openPage(phone, address + "/?retry=200");
  assert.equal(await session(page), "join");
  world.trick = () => null;
  world.release();
});

test("when only the storage was cleared, the phone gets its forms again without joining, and stays the one that made its reports", async () => {
  const { page, phone, address, world } = await begin();
  const devtools = await phone.newCDPSession(page);
  await page.goto("about:blank");
  await devtools.send("Storage.clearDataForOrigin", { origin: address, storageTypes: "indexeddb" });
  const again = await openPage(phone, address);
  assert.equal(await session(again), "ready");
  const id = await scout(again, "qm1", 2);
  await allSent(again);
  world.devices.clear(); // an admin has removed it
  await again.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
  await change(again, id);
  await tap(again, id, "q_auto", 7);
  await save(again, id);
  await allSent(again);
  assert.deepEqual([world.reports.get(id)!.report.answers.q_auto, world.aside], [7, []], "another phone may not correct this report");
});

test("the installation is made once, also when two windows join at the same moment and after joining again", async () => {
  const { phone, address, world } = await fresh(), pages = [await openPage(phone, address), await openPage(phone, address)];
  await Promise.all(pages.map(page => page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"))));
  world.devices.set("old", [...world.devices.values()][0]!);
  await pages[0]!.evaluate(() => window.phone.join("DEMO-DEMO", "Theo"));
  assert.equal(new Set([...world.devices.values()].map(d => d.installation)).size, 1);
});

test("a browser that stores nothing says so when somebody wants to join", async () => {
  const { phone, address } = await fresh();
  await phone.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException("no", "SecurityError"); }; });
  const page = await openPage(phone, address);
  assert.equal(await session(page), "join");
  assert.match((await sentence(page, () => window.phone.join("DEMO-DEMO", "Avery")))!, /This browser does not let the app store anything/);
});

test("without an event nobody can start a report, and the sentence says what to do", async () => {
  const { page, world } = await begin();
  world.event = null;
  await refresh(page);
  const told = await sentence(page, () => window.phone.hands.start("match", { match: "qm1" }));
  assert.equal(told, "No event is active yet. An admin has to choose one first.");
});

/* ---------- forms this app cannot draw ---------- */

const timer: FormDoc = {
  ...matchForm, title: "Match with timer",
  pages: [{ id: "p_1", title: "One", items: [{ id: "q_time", type: "timer", label: "Time", width: "full", set: {} }] }],
};
const slugsAndOutdated = (page: Page) =>
  page.evaluate(() => [window.phone.bundle.value!.designs.map(d => d.slug), window.phone.outdated.value]);

test("a version with a widget this app does not know is not used, and the phone goes on with the last one it can draw", async () => {
  const { page, world } = await begin();
  await world.publish("match", { ...matchForm, title: "Match two" });
  await refresh(page);
  await world.publish("match", timer);
  await refresh(page);
  assert.deepEqual([await matchVersion(page), await page.evaluate(() => window.phone.outdated.value)], [2, ["Match with timer"]]);
  assert.equal(await page.evaluate(() => window.phone.ready.value.forms), false);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.deepEqual([await matchVersion(page), await page.evaluate(() => window.phone.outdated.value)], [2, ["Match with timer"]]);
  const id = await scout(page, "qm1");
  await allSent(page);
  const second = [...world.versions.values()].find(v => v.doc.kind === "form" && v.doc.title === "Match two")!;
  assert.equal(world.reports.get(id)!.report.version, second.id);
  await world.publish("match", { ...matchForm, title: "Match four" });
  await refresh(page);
  assert.deepEqual([await matchVersion(page), await page.evaluate(() => window.phone.outdated.value)], [4, []]);
});

test("a form that this app could never draw is left out and named, and after an app update it is there without signal", async () => {
  const { page, world } = await begin();
  await world.publish("climb", { ...timer, title: "Climb" });
  await refresh(page);
  assert.deepEqual(await slugsAndOutdated(page), [["match", "pit"], ["Climb"]]);
  world.trick = () => "cut";
  await page.evaluate(() => window.phone.store.write(async d => { // as if the new app knew the widget
    const stored = (await d.get<{ bundle: { designs: { live: { needs: string[] } }[] } }>("kv", "bundle"))!;
    for (const design of stored.bundle.designs) design.live.needs = [];
    d.put("kv", "bundle", stored);
  }));
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.deepEqual(await slugsAndOutdated(page), [["match", "pit", "climb"], []]);
});

test("an older app that is put back does not use a form that only the newer one can draw", async () => {
  const { page, world } = await begin();
  await page.evaluate(() => window.phone.store.write(async d => { // what the newer app has stored
    const stored = (await d.get<{ bundle: Bundle; drawable: Record<string, Version> }>("kv", "bundle"))!, [match] = stored.bundle.designs;
    match!.live = stored.drawable[match!.id] = { ...match!.live, needs: ["timer"] };
    d.put("kv", "bundle", stored);
  }));
  world.trick = () => "cut";
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.deepEqual(await slugsAndOutdated(page), [["pit"], ["Match"]]);
});

test("when two downloads of the forms cross, the one that was asked for last counts", async () => {
  const { page, world } = await begin();
  await allSent(page);
  await page.evaluate(async () => { // the first answer has left the server, but it comes only when the test lets it go
    const real = window.fetch, { promise, resolve } = Promise.withResolvers<void>();
    window.fetch = async (...args) => {
      window.fetch = real;
      const answer = await real(...args);
      hasLeft.resolve();
      return promise.then(() => answer);
    };
    const hasLeft = Promise.withResolvers<void>(), first = window.phone.refresh();
    Object.assign(window, { letGo: () => { resolve(); return first; } });
    await hasLeft.promise;
  });
  await world.publish("match", { ...matchForm, title: "Match two" });
  await refresh(page);
  assert.equal(await matchVersion(page), 2);
  await page.evaluate(() => (window as unknown as { letGo(): Promise<void> }).letGo());
  assert.equal(await matchVersion(page), 2);
});

test("a late download in another window does not bring back the scout who had the phone before", async () => {
  const { page, world, phone, address } = await begin(), other = await openPage(phone, address);
  for (const one of [page, other]) await allSent(one);
  world.trick = ({ path }) => (path === "/api/bundle" && !world.holding() ? "hold" : null);
  const late = await other.evaluateHandle(() => ({ over: window.phone.refresh() }));
  await eventually(() => world.holding() === 1); // it says Avery
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Mia"));
  await allSent(page);
  world.trick = () => null;
  world.release();
  await late.evaluate(({ over }) => over);
  const names = await Promise.all([page, other].map(one => one.evaluate(() => window.phone.bundle.value!.me.name)));
  assert.deepEqual([...names, (await look(page, await start(page))).draft!.scout], ["Mia", "Mia", "Mia"]);
});

test("a draft that this app cannot draw says that the app needs an update", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { store, hands } = window.phone, version = hands.look(id).draft!.version;
    await store.write(async d => d.put("versions", version, { ...(await d.get<object>("versions", version)), needs: ["timer"] }));
  }, id);
  assert.match((await sentence(page, id => window.phone.versionOf(id), id))!, /needs a newer version of the app/);
});

test("pages and the look travel like forms, without a special case", async () => {
  const { page, world } = await begin();
  const colors = { preset: "", ground: "", panel: "", ink: "", soft: "", line: "", accent: "" };
  const look: LookDoc = { kind: "look", app: "Test", logo: "", ...colors, radius: 1, size: "normal", edge: 1 };
  await world.publish("look", look);
  await world.publish("team", { kind: "page", title: "Team", about: "team", items: [] });
  const backup = world.backup();
  await world.publish("look", { ...look, app: "Newer" });
  await refresh(page);
  assert.deepEqual(await page.evaluate(() => window.phone.bundle.value!.designs.map(d => d.kind)), ["form", "form", "look", "page"]);
  world.restore(backup);
  await allSent(page);
  assert.equal(world.versions.size, 5, "the lost version of the look came back from the phone");
});

/* ---------- forgetting ---------- */

/** The event is long over. Its clock and the backup are the server's. */
async function over(world: World, page: Page, backedUpAt: string | null): Promise<void> {
  world.event = { ...world.event!, key: "2027next" };
  world.backedUpAt = backedUpAt;
  await page.evaluate(() => window.phone.send());
}
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const keptIds = (page: Page) => page.evaluate(() => window.phone.kept.value.map(k => k.id));

test("a phone forgets reports and photos when their event is over and a later backup covers them, and nothing else", async () => {
  const { page, world } = await begin(), match = await scout(page, "qm1"), pit = await scoutPit(page, "9975", ["q_front", "q_shooter"]);
  const draft = await start(page, { match: "qm2", team: "9972", seat: "red1" }), corrected = await scout(page, "qm3");
  await change(page, corrected);
  await tap(page, corrected, "q_auto", 9);
  await allSent(page);

  await over(world, page, inDays(-1));
  await allSent(page);
  assert.equal((await keptIds(page)).length, 4, "neither over nor covered");
  world.backedUpAt = inDays(1);
  await allSent(page);
  assert.equal((await keptIds(page)).length, 4, "covered, but the event runs until tomorrow");
  world.backedUpAt = inDays(-1);
  world.ahead = 5 * 86_400_000;
  await allSent(page);
  assert.equal((await keptIds(page)).length, 4, "over, but the backup is older than the reports");

  world.backedUpAt = inDays(4);
  await allSent(page);
  await until(page, () => window.phone.kept.value.length === 2);
  assert.deepEqual(await keptIds(page), [corrected, draft], "drafts stay");
  assert.deepEqual(await page.evaluate(() => window.phone.store.read(d => d.keys("photos"))), []);
  assert.deepEqual([world.reports.has(match), world.reports.has(pit.id)], [true, true]);
  await until(page, () => window.phone.allSent.value);
  await save(page, corrected);
  await allSent(page);
  assert.equal(world.reports.get(corrected)!.report.answers.q_auto, 9, "a correction of a sent report still goes");
});

test("while an event is still the chosen one it is not over, even if its dates say so", async () => {
  const { page, world } = await begin();
  world.event = { ...world.event!, starts: "2026-02-20", ends: "2026-02-22" }; // somebody typed last year's dates
  await refresh(page);
  const id = await scout(page, "qm1");
  world.backedUpAt = inDays(1);
  await allSent(page);
  await allSent(page);
  assert.deepEqual(await keptIds(page), [id]);
  await over(world, page, inDays(1)); // now another one is chosen
  await until(page, () => window.phone.kept.value.length === 0);
});

test("a wrong clock on the phone deletes nothing", async () => {
  const { page, world } = await begin(), id = await scout(page, "qm1");
  await allSent(page);
  await page.clock.setFixedTime(new Date("2035-01-01"));
  await over(world, page, inDays(0.5));
  await allSent(page);
  assert.deepEqual(await keptIds(page), [id]);
});

test("after a backup was put back, a newer backup does not cover what the server has just lost", async () => {
  const { page, world } = await begin(), empty = world.backup(), id = await scout(page, "qm1");
  await allSent(page);
  world.restore(empty);
  world.ahead = 5 * 86_400_000;
  await over(world, page, inDays(4)); // made after the restore, without the report
  await allSent(page);
  assert.deepEqual([await keptIds(page), world.reports.has(id)], [[id], true], "the phone had the only copy");
  world.backedUpAt = inDays(6);
  await allSent(page);
  await until(page, () => window.phone.kept.value.length === 0);
});

test("a phone forgets nothing while something is not sent", async () => {
  const { page, world } = await begin(), sent = await scout(page, "qm1");
  await allSent(page);
  world.trick = ({ method }) => (method === "PUT" ? 500 : null);
  const waiting = await scout(page, "qm2");
  world.ahead = 5 * 86_400_000;
  await over(world, page, inDays(4));
  const hellos = world.hellos.length;
  for (let n = 0; n < 3; n++) await page.evaluate(() => window.phone.send());
  await eventually(() => world.hellos.length >= hellos + 2);
  assert.deepEqual(await keptIds(page), [waiting, sent]);
});

test("forms that nobody needs any more go with the reports, and the ones in use stay", async () => {
  const { page, world } = await begin(), versions = () => page.evaluate(() => window.phone.store.read(d => d.keys("versions")));
  await scout(page, "qm1");
  const draft = await start(page, { team: "9971" }, "pit");
  await world.publish("match", { ...matchForm, title: "Match two" });
  await world.publish("pit", { ...pitForm, title: "Pit two" });
  await allSent(page);
  assert.equal((await versions()).length, 4);
  world.ahead = 5 * 86_400_000;
  await over(world, page, inDays(4));
  await until(page, () => window.phone.kept.value.length === 1);
  await page.evaluate(() => navigator.locks.request("send", async () => {})); // the pass that cleans up is over
  assert.equal((await versions()).length, 3);
  assert.equal(await page.evaluate(id => window.phone.versionOf(id).then(v => v.doc.title), draft), "Pit");
});

/* ---------- ready for no signal ---------- */

test("the list Ready for no signal says what is missing", async () => {
  const { page, world, phone, address } = await begin();
  await until(page, () => window.phone.ready.value.space);
  const ready = await page.evaluate(() => window.phone.ready.value);
  assert.deepEqual(ready, { app: false, forms: true, schedule: true, installed: false, space: true });
  world.event = { ...world.event!, matches: [] };
  await refresh(page);
  await until(page, () => !window.phone.ready.value.schedule);
  // As on an iPhone when the app was opened from the home screen.
  await phone.addInitScript(() => { Object.defineProperty(navigator, "standalone", { value: true }); });
  await until(await openPage(phone, address), () => window.phone.ready.value.installed);
});

test("a window that hears from another one while it waits for new forms still gets them", async () => {
  const { page, world, phone, address } = await begin(), other = await openPage(phone, address);
  for (const one of [page, other]) await allSent(one);
  await world.publish("match", { ...matchForm, title: "Match two" });
  world.trick = ({ path }) => (path === "/api/bundle" ? "hold" : null);
  const late = await other.evaluateHandle(() => ({ over: window.phone.refresh() }));
  await eventually(() => world.holding() === 1);
  await page.evaluate(() => window.phone.rename("Mia"));
  await until(other, () => window.phone.bundle.value!.me.name === "Mia");
  world.trick = () => null;
  world.release();
  await late.evaluate(({ over }) => over);
  assert.equal(await matchVersion(other), 2);
});

test("two windows show the same forms when one of them has got new ones", async () => {
  const { page, world, phone, address } = await begin(), other = await joined(phone, address);
  await world.publish("match", { ...matchForm, title: "Match two" });
  await refresh(page);
  await until(other, () => window.phone.bundle.value!.designs[0]!.live.number === 2);
});
