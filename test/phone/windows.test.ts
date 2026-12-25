// Several windows of the app on one phone, for example a tab and the installed app: they never overwrite each other, and only one sends.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import {
  allSent, eventually, look, open, openPage, RED1, save, scout, scoutPit, sentence, sentTimes, start, stateOf, tap, until,
} from "../help/phone/scout.ts";
import { stage } from "../help/phone/stage.ts";

const { begin } = stage(5329);
const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));

/* ---------- one report in several windows ---------- */

test("two windows never overwrite each other's draft without saying so", async () => {
  const { page, phone, address } = await begin(), id = await start(page), other = await openPage(phone, address);
  await open(other, id);
  await tap(page, id, "q_auto", 3);
  await until(other, () => window.phone.kept.value[0]!.draft!.answers.q_auto === 3); // it can see the news
  const told = await other.evaluate(async id => {
    const { hands, ChangedElsewhere } = window.phone;
    return hands.tap(id, "q_teleop", 1).then(() => null, (e: Error) => [e instanceof ChangedElsewhere, e.message]);
  }, id);
  assert.deepEqual(told, [true, "This form was changed in another window. Open it again to go on with the newest answers."]);
  assert.match((await sentence(other, id => window.phone.hands.save(id), id))!, /changed in another window/, "Save must not get around it");
  assert.deepEqual([(await look(page, id)).draft!.answers.q_auto, (await look(page, id)).draft!.answers.q_teleop], [3, 0]);
  await open(other, id);
  await tap(other, id, "q_teleop", 1);
  assert.match((await sentence(page, id => window.phone.hands.tap(id, "q_auto", 4), id))!, /changed in another window/);
  await open(page, id);
  await tap(page, id, "q_auto", 4);
  const { draft } = await look(page, id);
  assert.deepEqual([draft!.answers.q_auto, draft!.answers.q_teleop], [4, 1]);
});

test("a window that stores the same draft again does not disturb the other one", async () => {
  const { page, phone, address } = await begin(), id = await start(page), other = await openPage(phone, address);
  await tap(page, id, "q_auto", 3);
  await until(other, () => window.phone.kept.value[0]!.draft!.answers.q_auto === 3);
  await open(other, id);
  await page.evaluate(id => window.phone.hands.keep(id), id);
  await tap(other, id, "q_auto", 4);
  assert.equal((await look(other, id)).draft!.answers.q_auto, 4);
});

test("a form that was saved or thrown away in one window cannot come back from the other", async () => {
  const { page, phone, address } = await begin(), other = await openPage(phone, address);
  const saved = await start(page), dropped = await start(page, { ...RED1, match: "qm2" });
  for (const id of [saved, dropped]) await open(other, id);
  await tap(page, saved, "q_auto", 3);
  await save(page, saved);
  await page.evaluate(id => window.phone.drop(id), dropped);
  for (const id of [saved, dropped]) {
    assert.match((await sentence(other, id => window.phone.hands.tap(id, "q_teleop", 1), id))!, /already closed/);
    assert.match((await sentence(other, id => window.phone.hands.save(id), id))!, /already closed/);
  }
  const kept = await other.evaluate(() => window.phone.kept.value.map(k => [k.id, k.draft, k.report!.answers.q_auto]));
  assert.deepEqual(kept, [[saved, null, 3]]);
});

test("two windows that start the same place at the same moment get the same report", async () => {
  const { page, phone, address } = await begin(), other = await openPage(phone, address);
  for (let n = 1; n <= 10; n++) {
    const place = { ...RED1, match: "qm" + n }, [a, b] = await Promise.all([start(page, place), start(other, place)]);
    assert.equal(a, b, place.match);
  }
  await page.evaluate(() => window.phone.entries.loadAgain()); // what is on the disk, and not only what this window knows
  assert.equal(await page.evaluate(() => window.phone.kept.value.length), 10);
});

test("a window cannot throw away answers it has not seen yet", async () => {
  const { page, phone, address } = await begin(), id = await start(page), other = await openPage(phone, address);
  await open(other, id);
  await other.evaluate(() => { BroadcastChannel.prototype.postMessage = () => {}; }); // its news does not arrive
  await tap(other, id, "q_auto", 7);
  assert.match((await sentence(page, id => window.phone.drop(id), id))!, /changed in another window/);
  await page.evaluate(() => window.phone.entries.loadAgain()); // now this window knows
  assert.equal((await look(page, id)).draft!.answers.q_auto, 7);
  await page.evaluate(id => window.phone.drop(id), id);
  assert.deepEqual(await page.evaluate(() => window.phone.kept.value), []);
});

test("three windows that fill in one report at the same moment lose no tap that was stored", async t => {
  const { world, page, phone, address } = await begin(), id = await start(page);
  const pages = [page, await openPage(phone, address), await openPage(phone, address)];
  /** Counts up a question of its own for a second and saves now and then. When it is told that it is behind, it opens the report again. */
  const work = (page: Page, question: string) => page.evaluate(async ([id, question]) => {
    const { hands, ChangedElsewhere } = window.phone, done = { taps: 0, told: 0 };
    const again = async () => {
      do await (hands.look(id).draft ? hands.open(id) : hands.change(id)); while (!hands.copies.get(id)!.draft);
    };
    await again();
    for (const end = performance.now() + 1000; performance.now() < end; await new Promise(ok => setTimeout(ok, Math.random() * 10))) {
      try {
        if (Math.random() < 0.1) await hands.save(id).then(again);
        await hands.tap(id, question, Number(hands.copies.get(id)!.draft.answers[question]) + 1);
        done.taps++;
      } catch (e) {
        if (!(e instanceof ChangedElsewhere)) throw e;
        done.told++;
        await again();
      }
    }
    return done;
  }, [id, question] as const);
  const [a, b, c] = await Promise.all([work(pages[0]!, "q_auto"), work(pages[1]!, "q_teleop"), work(pages[2]!, "q_broke")]);
  t.diagnostic(a.taps + b.taps + c.taps + " taps, and " + (a.told + b.told + c.told) + " times a window was told that it is behind");
  await page.evaluate(id => window.phone.hands.stored(id), id);
  if ((await look(page, id)).draft) await open(page, id).then(() => save(page, id));
  await allSent(page);
  const { q_auto, q_teleop, q_broke } = world.reports.get(id)!.report.answers;
  assert.deepEqual([q_auto, q_teleop, Number(q_broke)], [a.taps, b.taps, c.taps]);
});

/* ---------- sending ---------- */

test("two windows never send at the same time, and every report goes once", async () => {
  const { world, page, phone, address } = await begin(), other = await openPage(phone, address);
  world.trick = () => "cut";
  const ids: string[] = [];
  for (let n = 1; n <= 6; n++) ids.push(await scout(n % 2 ? page : other, "qm" + n));
  await scoutPit(page, "9975", ["q_front", "q_shooter"]);
  world.trick = () => null;
  world.calls = [];
  await Promise.all([allSent(page), allSent(other)]);
  assert.deepEqual(ids.map(id => sentTimes(world, id)), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual([world.mostAtOnce, world.reports.size, world.photos.size], [1, 7, 2]);
  assert.deepEqual(await other.evaluate(() => window.phone.kept.value.map(k => k.state)), Array(7).fill("sent"));
});

test("a window that the phone has put to sleep while sending does not stop the other one for good", async () => {
  const { world, page, phone, address } = await begin();
  await allSent(page);
  world.trick = ({ method }) => (method === "PUT" ? "hold" : null);
  const first = await scout(page, "qm1");
  await eventually(() => world.holding() > 0);
  const session = await phone.newCDPSession(page);
  await session.send("Page.setWebLifecycleState", { state: "frozen" });
  world.trick = () => null;

  const other = await openPage(phone, address + "/?silence=300");
  const second = await scout(other, "qm2");
  await until(other, () => window.phone.chip.value.text === "All sent");
  assert.ok(world.reports.has(second));
  await session.send("Page.setWebLifecycleState", { state: "active" });
  world.release();
  await allSent(page);
  assert.deepEqual([world.reports.size, await stateOf(page, first), await stateOf(page, second)], [2, "sent", "sent"]);
});

test("a window keeps its turn while it is awake, also when one upload takes very long, and never takes it from itself", async () => {
  const { world, page, phone, address } = await begin("?silence=400"), other = await openPage(phone, address + "/?silence=400");
  await allSent(page);
  await allSent(other);
  world.trick = ({ method }) => (method === "PUT" ? "hold" : null);
  const id = await scout(page, "qm1");
  await eventually(() => world.holding() > 0);
  for (const one of [page, other]) await one.evaluate(() => window.phone.send());
  await pause(1500);
  assert.deepEqual([world.mostAtOnce, sentTimes(world, id)], [1, 1]);
  world.trick = () => null;
  world.release();
  await until(page, () => window.phone.chip.value.text === "All sent");
});
