// Filling in and saving: every tap is stored, a refresh brings the form back, and Save only says so when it is true.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { BrowserContext } from "playwright-core";
import { matchForm } from "../help/phone/forms.ts";
import { allSent, change, joined, look, open, RED1, save, scout, sentence, smallPhone, start, tap, until } from "../help/phone/scout.ts";
import { stage } from "../help/phone/stage.ts";

const { begin, fresh } = stage(5321);

/* ---------- every tap, and a refresh ---------- */

test("a report starts with real zeros, empty answers and a list of what nobody touched", async () => {
  const { page } = await begin(), id = await start(page), { draft, report, state } = await look(page, id);
  assert.deepEqual(draft!.answers, { q_auto: 0, q_teleop: 0, q_broke: false, q_driver: null, q_comments: null });
  assert.deepEqual(draft!.untapped, ["q_auto", "q_teleop", "q_broke"]);
  assert.deepEqual([draft!.scout, draft!.event, draft!.revision, report, state], ["Avery", "2027test", 1, null, "draft"]);
});

test("a refresh brings the open form back as it was: answers, page and Undo", async () => {
  const { page } = await begin(), id = await start(page);
  await tap(page, id, "q_auto", 1);
  await tap(page, id, "q_auto", 2);
  await page.evaluate(id => window.phone.hands.turn(id, 1), id);
  await tap(page, id, "q_driver", 4);
  const before = await look(page, id);
  await page.reload();
  const after = await open(page, id);
  assert.deepEqual(after, { draft: before.draft, page: 1, taps: [["q_auto", 0], ["q_auto", 1], ["q_driver", null]] });
  assert.equal(after.draft.answers.q_auto, 2);
});

test("many quick taps that nobody waits for all end up on disk in the right order", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands } = window.phone;
    await Promise.all(Array.from({ length: 300 }, (_, i) => hands.tap(id, i % 2 ? "q_auto" : "q_teleop", i + 1)));
  }, id);
  await page.reload();
  const { draft, taps } = await open(page, id);
  assert.deepEqual([draft.answers.q_teleop, draft.answers.q_auto, taps.length], [299, 300, 300]);
});

test("a tap that has to be stored a second time never lands on top of the next one", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands } = window.phone, real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) { // only the first one goes wrong
      IDBDatabase.prototype.transaction = real;
      const t = real.apply(this, args);
      t.abort();
      return t;
    };
    await Promise.all([hands.tap(id, "q_auto", 1), hands.tap(id, "q_auto", 2), hands.tap(id, "q_auto", 3)]);
  }, id);
  assert.equal((await look(page, id)).draft!.answers.q_auto, 3);
  await page.reload();
  assert.equal((await open(page, id)).draft.answers.q_auto, 3);
});

test("an answer that is undefined is stored as left empty and never as not asked, and what Vue wraps can be stored", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands, keepDraft } = window.phone, { draft, page, taps } = hands.copies.get(id)!;
    const wrapped = new Proxy({ ...draft, answers: { ...draft.answers, q_driver: undefined, q_auto: NaN } }, {});
    await keepDraft({ id, draft: wrapped as unknown as typeof draft, page, taps });
  }, id);
  const { draft } = await look(page, id);
  assert.deepEqual([draft!.answers.q_driver, draft!.answers.q_auto, "q_driver" in draft!.answers], [null, null, true]);
});

test("starting the same place again goes on with the unfinished form, also when the team was typed by hand", async () => {
  const { page } = await begin(), id = await start(page);
  await tap(page, id, "q_auto", 5);
  await page.evaluate(async id => {
    const { hands } = window.phone;
    hands.copies.get(id)!.draft.team = "9980B";
    await hands.keep(id);
  }, id);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.equal(await start(page), id);
  assert.deepEqual([(await look(page, id)).draft!.team, (await look(page, id)).draft!.answers.q_auto], ["9980B", 5]);
  assert.notEqual(await start(page, { ...RED1, seat: "red2" }), id, "another robot is another report");
  assert.notEqual(await start(page, { ...RED1, match: "qm2" }), id);
  const pit = await start(page, { team: "9971" }, "pit");
  assert.equal(await start(page, { team: "9971" }, "pit"), pit);
  assert.notEqual(await start(page, { team: "9972" }, "pit"), pit);
});

test("a form is finished on the version it was started on, also after a refresh and when the form was put away", async () => {
  const { page, world } = await begin(), id = await start(page), first = world.designs[0]!.live.id;
  await tap(page, id, "q_auto", 2);
  await world.publish("match", { ...matchForm, title: "Match two", pages: matchForm.pages.slice(0, 1) });
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(() => window.phone.bundle.value!.designs[0]!.live.number), 2);
  assert.equal(await page.evaluate(id => window.phone.versionOf(id).then(v => v.doc.title), id), "Match");
  world.designs = world.designs.filter(d => d.slug !== "match");
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(id => window.phone.versionOf(id).then(v => v.id), id), first);
  await page.evaluate(id => window.phone.hands.open(id).then(() => window.phone.hands.save(id)), id);
  await allSent(page);
  assert.equal(world.reports.get(id)!.report.version, first);
});

/* ---------- Save ---------- */

test("Save makes revision 1, a correction makes revision 2, and until then the saved one stays as it is", async () => {
  const { page } = await begin(), id = await start(page);
  await tap(page, id, "q_auto", 3);
  await save(page, id);
  const saved = await look(page, id);
  assert.deepEqual([saved.draft, saved.report!.revision, saved.report!.answers.q_auto, saved.taps, saved.page], [null, 1, 3, [], 0]);
  await change(page, id);
  await tap(page, id, "q_auto", 4);
  const open = await look(page, id);
  assert.deepEqual([open.draft!.revision, open.draft!.answers.q_auto, open.report!.answers.q_auto], [2, 4, 3]);
  await save(page, id);
  assert.deepEqual([(await look(page, id)).report!.revision, (await look(page, id)).report!.answers.q_auto], [2, 4]);
});

test("Save resolves only when the browser has confirmed it on disk, with strict durability", async () => {
  const { page } = await begin(), id = await start(page);
  const seen = await page.evaluate(async id => {
    const real = IDBDatabase.prototype.transaction, steps: string[] = [];
    IDBDatabase.prototype.transaction = function (stores, mode, options) {
      const t = real.call(this, stores, mode, options);
      if (options?.durability === "strict") t.addEventListener("complete", () => steps.push("on disk"));
      return t;
    };
    await window.phone.hands.save(id);
    return [...steps, "saved"];
  }, id);
  assert.deepEqual(seen, ["on disk", "saved"]);
});

test("when the phone cannot write at the last moment, Save says so, nothing is closed, and the next Save works", async () => {
  const { page } = await begin(), id = await start(page);
  await tap(page, id, "q_auto", 3);
  await page.evaluate(() => {
    // Every single request works. Only at the very end the whole does not get through.
    const real = IDBTransaction.prototype.commit;
    Object.assign(window, { heal: () => { IDBTransaction.prototype.commit = real; } });
    IDBTransaction.prototype.commit = function () { this.abort(); };
  });
  assert.match((await sentence(page, id => window.phone.hands.save(id), id))!, /Not stored.*Keep this page open and try again/);
  const { draft, report } = await look(page, id);
  assert.deepEqual([draft!.answers.q_auto, report], [3, null]);
  await page.evaluate(() => (window as unknown as { heal(): void }).heal());
  await save(page, id);
  assert.equal((await look(page, id)).report!.answers.q_auto, 3);
});

test("a full phone says so, keeps the draft, still sends what it has, and saves again when there is room", async () => {
  const { phone, world, address } = await fresh(), makeRoom = await smallPhone(phone, address, 20_000_000);
  const page = await joined(phone, address);
  const first = await start(page), second = await start(page, { ...RED1, match: "qm2" });
  world.trick = () => 500; // so that the first one is still waiting when the phone is full
  await save(page, first);
  let stored = 0, told: string | null = null;
  while (!told) {
    await page.evaluate(() => window.phone.hands.fill());
    told = await tap(page, second, "q_auto", stored + 1).then(() => null, (e: Error) => e.message);
    if (!told) stored++;
  }
  assert.match(told, /this phone is full/);
  assert.match((await sentence(page, id => window.phone.hands.save(id), second))!, /this phone is full/);
  assert.deepEqual([(await look(page, second)).report, (await look(page, second)).draft!.answers.q_auto], [null, stored]);
  world.trick = () => null;
  await allSent(page);
  assert.ok(world.reports.has(first), "a full phone must be able to send");
  await makeRoom();
  await save(page, second);
  await allSent(page);
  assert.equal(world.reports.get(second)!.report.answers.q_auto, stored + 1);
});

test("a storage that does not answer is told after a while, to all who wait at once, and the next tap tries again", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(() => { Object.assign(window, { heal: window.phone.hands.hangStorage() }); });
  assert.match((await sentence(page, id => window.phone.hands.save(id), id))!, /Not stored/);
  const { told, ms } = await page.evaluate(async id => {
    const { hands } = window.phone, from = performance.now();
    const taps = Array.from({ length: 30 }, (_, n) => hands.tap(id, "q_auto", n + 1).then(() => "stored", (e: Error) => e.message));
    return { told: await Promise.all(taps), ms: performance.now() - from };
  }, id);
  assert.ok(told.every(what => /Not stored/.test(what)));
  assert.ok(ms < 3000, "30 taps in a row were told after " + ms + " ms"); // one after the other they would need twelve seconds
  await page.evaluate(() => (window as unknown as { heal(): void }).heal());
  await tap(page, id, "q_auto", 31);
  await page.reload();
  assert.equal((await open(page, id)).draft.answers.q_auto, 31);
});

test("Save tapped twice is one save, and a late write of the same draft changes nothing", async () => {
  const { page, world } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands } = window.phone;
    await Promise.all([hands.save(id), hands.save(id)]);
    await hands.keep(id); // a watcher of the screen that fires once more
    await hands.save(id);
  }, id);
  const { report, draft } = await look(page, id);
  assert.deepEqual([report!.revision, draft], [1, null]);
  await allSent(page);
  assert.equal(world.reports.size, 1);
});

test("a tap that comes while Save is at work is part of the report", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands } = window.phone, saving = hands.save(id);
    await hands.tap(id, "q_teleop", 9);
    await saving;
  }, id);
  assert.equal((await look(page, id)).report!.answers.q_teleop, 9);
});

test("half emoji and zero characters never reach the report", async () => {
  const { page, world } = await begin(), id = await start(page);
  await page.evaluate(id => {
    const half = String.fromCharCode(0xd83d), zero = String.fromCharCode(0);
    return window.phone.hands.tap(id, "q_comments", "half " + half + ", zero" + zero + ", whole 😀");
  }, id);
  await save(page, id);
  await allSent(page);
  assert.equal(world.reports.get(id)!.report.answers.q_comments, "half " + String.fromCharCode(0xfffd) + ", zero, whole 😀");
  assert.deepEqual(world.aside, []);
});

test("throwing a draft away removes it, and throwing a correction away leaves the saved report", async () => {
  const { page } = await begin(), gone = await start(page), stays = await start(page, { ...RED1, match: "qm2" });
  await page.evaluate(id => window.phone.drop(id), gone);
  await page.evaluate(async id => {
    const { hands, drop } = window.phone;
    await hands.tap(id, "q_auto", 3);
    await hands.save(id);
    await hands.change(id);
    await hands.tap(id, "q_auto", 8);
    await drop(id);
  }, stays);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  const kept = await page.evaluate(() => window.phone.kept.value.map(k => [k.id, k.draft, k.report?.answers.q_auto]));
  assert.deepEqual(kept, [[stays, null, 3]]);
});

/* ---------- the last match ---------- */

test("the last match follows saves and skips, not corrections, and goes on past matches this phone already has", async () => {
  const { page } = await begin(), last = () => page.evaluate(() => window.phone.lastMatch.value);
  assert.equal(await last(), null);
  const first = await scout(page, "qm1");
  assert.equal(await last(), "qm1");
  await page.evaluate(() => window.phone.skip("qm2"));
  assert.equal(await last(), "qm2");
  await scout(page, "qm4");
  await change(page, first);
  await save(page, first);
  assert.equal(await last(), "qm4", "a correction of match 1 must not send the scout back to match 2");
  await scout(page, "qm3");
  assert.equal(await last(), "qm4", "match 3 was filled in later, and match 4 is already here");
  await page.reload();
  await until(page, () => window.phone.lastMatch.value === "qm4");
});

test("a match that is typed in later never takes the scout back", async () => {
  const { page } = await begin();
  for (const match of ["qm9", "qm10", "qm11", "qm12"]) await scout(page, match);
  await scout(page, "qm3"); // from a printed sheet
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), "qm12");
});

test("when the last report was about an earlier match, its correction takes the scout back to the match after that one", async () => {
  const { page } = await begin();
  await scout(page, "qm9");
  await page.evaluate(() => window.phone.skip("qm10")); // by mistake
  const id = await scout(page, "qm11");
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), "qm11");
  await change(page, id);
  await page.evaluate(async id => {
    const { hands } = window.phone;
    hands.copies.get(id)!.draft.match = "qm10";
    await hands.save(id);
  }, id);
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), "qm10", "match 11 comes next");
});

test("only the match form moves the scout on, not a ranking that is saved first", async () => {
  const { page, world } = await begin();
  await world.publish("ranking", { ...matchForm, title: "Ranking", about: "match" });
  await page.evaluate(() => window.phone.refresh());
  await scout(page, "qm9");
  await save(page, await start(page, { match: "qm10" }, "ranking"));
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), "qm9", "match 10 itself was never filled in");
});

test("the last match belongs to its event", async () => {
  const { page, world } = await begin(), id = await start(page), event = world.event!;
  await save(page, id);
  world.event = { ...event, key: "2027other" };
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), null);
  world.event = event;
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(() => window.phone.lastMatch.value), "qm1");
});

/* ---------- the storage itself ---------- */

// On a busy machine a window that is closed at the wrong moment locked the storage of the next one for up to 35 seconds.
// That cannot be made to happen on demand, so this looks at what prevents it.
test("a window that leaves lets go of the storage at once and begins nothing new", async () => {
  const { page } = await begin(), id = await start(page);
  const seen = await page.evaluate(async id => {
    const { hands, store } = window.phone, real = IDBDatabase.prototype.transaction, seen = { begun: 0, aborted: 0 };
    const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));
    IDBDatabase.prototype.transaction = function (...args) {
      const t = real.apply(this, args);
      seen.begun++;
      t.addEventListener("abort", () => { seen.aborted++; });
      return t;
    };
    void store.write(async d => { for (;;) await d.get("kv", "last"); }).catch(() => {}); // is at work when the window leaves
    await pause(50);
    dispatchEvent(new PageTransitionEvent("pagehide"));
    seen.begun = 0;
    void hands.tap(id, "q_auto", 1).catch(() => {});
    await pause(500);
    return seen;
  }, id);
  assert.deepEqual(seen, { begun: 0, aborted: 1 });
});

test("a page that only seemed to leave goes on with its work, and nothing is lost", { timeout: 60_000 }, async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(async id => {
    const { hands } = window.phone, taps = [1, 2, 3].map(n => hands.tap(id, "q_auto", n));
    dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); // the browser keeps the page for the Back button
    await Promise.all(taps);
  }, id);
  await page.reload();
  assert.equal((await open(page, id)).draft.answers.q_auto, 3);
});

/** Does to the storage what the first start of a later version of the app will do. */
async function newerApp(phone: BrowserContext, address: string): Promise<void> {
  const newer = await phone.newPage();
  await newer.goto(address + "/icons/favicon.png");
  await newer.evaluate(() => new Promise<void>((ok, no) => {
    const request = indexedDB.open("scouting", 2);
    request.onupgradeneeded = () => request.result.createObjectStore("results");
    request.onsuccess = () => { request.result.close(); ok(); };
    request.onblocked = () => no(new Error("the old window does not let go"));
  }));
}

test("a newer app in another window can add a drawer, and this one goes on working, also when it is put back", async () => {
  const { page, phone, address } = await begin(), id = await start(page);
  await newerApp(phone, address);
  await tap(page, id, "q_auto", 3);
  await page.reload();
  await page.evaluate(id => window.phone.hands.open(id).then(() => window.phone.hands.save(id)), id);
  assert.equal((await look(page, id)).report!.answers.q_auto, 3);
});

test("a connection the browser has dropped is opened again without anybody noticing", async () => {
  const { page } = await begin(), id = await start(page);
  await page.evaluate(() => {
    const real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) {
      IDBDatabase.prototype.transaction = real;
      this.close();
      return real.apply(this, args);
    };
  });
  await tap(page, id, "q_auto", 3);
  await page.reload();
  assert.equal((await open(page, id)).draft.answers.q_auto, 3);
});

test("a storage that opened too late, after a crash for example, does not keep a newer app out", async () => {
  const { page, phone, address } = await begin();
  await page.addInitScript(() => { // the first answer comes after the app has given up waiting for it
    const real = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...args) {
      IDBFactory.prototype.open = real;
      const request = real.apply(this, args), late = new EventTarget() as IDBOpenDBRequest;
      request.onsuccess = () => setTimeout(() => {
        Object.defineProperty(late, "result", { value: request.result });
        late.onsuccess!(new Event("success"));
      }, 600);
      return late;
    };
  });
  await page.goto(address + "/?storage=300&retry=100");
  await until(page, () => window.phone.session.value === "ready");
  await page.waitForTimeout(700); // now the late one is open, too
  await newerApp(phone, address);
});
