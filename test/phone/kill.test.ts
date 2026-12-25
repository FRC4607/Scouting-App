// The whole browser is killed in the middle of filling in, of storing a photo, of saving and of sending. Then it is started again.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Page } from "playwright-core";
import { KillableChrome } from "../help/browser.ts";
import { allSent, change, eventually, look, open, openPage, photo, save, start, tap } from "../help/phone/scout.ts";
import { standIn, type StandIn, type World } from "../help/phone/server.ts";
import { SCREEN } from "../help/phone/stage.ts";
import { withPort } from "../help/ports.ts";
import { buildSite } from "../help/site.ts";

let server: StandIn, world: World, chrome: KillableChrome, page: Page;
before(async () => {
  const site = await buildSite("phone/page");
  server = await withPort(port => standIn(port, site), [5326]);
  world = await server.world();
  chrome = new KillableChrome({ ...SCREEN, serviceWorkers: "block" });
  await restart();
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
});
after(async () => {
  await server?.close();
  await chrome?.remove();
});

async function restart(): Promise<void> {
  page = await openPage(await chrome.start(), server.address());
}
const later = (ms: number) => new Promise(ok => setTimeout(ok, ms));
/** What the page has said before it was killed. It is sent at once, so nothing it says is a guess. */
function listen(): string[] {
  const said: string[] = [];
  page.on("console", message => { if (message.type() === "log") said.push(message.text()); });
  return said;
}

test("killed while a scout taps, the form comes back with every tap that was stored", async t => {
  const id = await start(page), counts: number[] = [];
  for (let round = 1; round <= 6; round++) {
    const said = listen(), kill = await chrome.aim();
    await open(page, id);
    page.evaluate(async id => {
      const { hands } = window.phone;
      for (let n = hands.look(id).draft!.answers.q_auto as number + 1; ; n++) {
        await hands.tap(id, "q_auto", n);
        console.log(String(n));
      }
    }, id).catch(() => {});
    await eventually(() => said.length > 0);
    await later(round * 37);
    await kill();
    await restart();
    const { draft, taps } = await open(page, id), stored = draft.answers.q_auto as number, last = Number(said.at(-1));
    counts.push(last);
    assert.ok(stored >= last, "stored " + stored + ", confirmed " + last);
    assert.equal(taps.length, stored, "Undo knows every tap");
  }
  t.diagnostic("confirmed taps after each kill: " + counts.join(", "));
  await page.evaluate(id => window.phone.drop(id), id);
});

test("killed at the moment of Save, there is either the whole draft or the saved report, and never less", async t => {
  let drafts = 0;
  for (let round = 0; round < 14; round++) {
    const id = await start(page, { match: "qm" + (round + 1), team: "9971", seat: "red1" }), said = listen(), corrected = round % 2 === 1;
    await tap(page, id, "q_auto", 1);
    if (corrected) {
      await save(page, id);
      await change(page, id);
    }
    await tap(page, id, "q_teleop", round);
    const kill = await chrome.aim();
    page.evaluate(async id => { await window.phone.hands.save(id); console.log("saved"); }, id).catch(() => {});
    await later(Math.floor(round / 3));
    await kill();
    await restart();
    const { draft, report } = await look(page, id), wanted = corrected ? 2 : 1;
    const saved = report?.revision === wanted;
    if (said.includes("saved")) assert.ok(saved, "round " + round + ": it said saved");
    assert.notEqual(saved, draft?.revision === wanted, "round " + round + ": one of the two, never both");
    assert.equal((saved ? report : draft)!.answers.q_teleop, round);
    if (corrected && !saved) assert.equal(report!.revision, 1, "the first save stays");
    if (saved) continue;
    drafts++;
    await open(page, id);
    await save(page, id);
  }
  t.diagnostic(drafts + " of 14 kills came before the save was on disk");
  await allSent(page);
  assert.equal(world.reports.size, 14);
  for (const { report } of world.reports.values()) assert.equal(report.answers.q_teleop, Number(report.match!.slice(2)) - 1);
});

test("killed while photos are made and stored, a photo is whole and in its place, or it is not there at all", async t => {
  const id = await start(page, { team: "9971" }, "pit");
  let there = 0;
  for (let round = 0; round < 8; round++) {
    const said = listen(), kill = await chrome.aim();
    await open(page, id);
    page.evaluate(async ([id, round]) => {
      const { hands, keepPhoto } = window.phone, file = await hands.drawing(1200, 900, round);
      console.log("begins");
      console.log(await keepPhoto(file, { report: id, question: "q_front" }));
    }, [id, round] as const).catch(() => {});
    await eventually(() => said.includes("begins"));
    await later(round * round * 6);
    await kill();
    await restart();
    const { draft } = await open(page, id), named = (draft.answers.q_front ?? []) as string[];
    const stored = await page.evaluate(() => window.phone.hands.photoHashes());
    assert.deepEqual(Object.keys(stored).sort(), [...named].sort(), "round " + round);
    for (const p of (await look(page, id)).photos) assert.equal(stored[p.id], p.sha256);
    if (said[1]) assert.ok(named.includes(said[1]), "a photo that was confirmed is there");
    there = named.length;
  }
  t.diagnostic(there + " of 8 photos were stored before the kill");
  await save(page, id);
  await allSent(page);
  assert.equal(world.photos.size, there);
});

test("killed again and again while sending, every report and photo arrives, and none of them twice", async () => {
  const before = world.reports.size, saved = new Map<string, number>();
  let turn = 0;
  for (let round = 0; round < 6; round++) {
    // Some replies are lost, some come late, and one in five has no connection.
    world.trick = ({ method }) => (method === "PUT" ? ([null, "lose", "hold", null, "cut"] as const)[turn++ % 5]! : null);
    for (let n = 0; n < 3; n++) {
      const id = await start(page, { match: "qm" + (20 + round * 3 + n), team: "9972", seat: "red2" });
      await tap(page, id, "q_auto", round * 10 + n);
      await save(page, id);
      saved.set(id, round * 10 + n);
    }
    const pit = await start(page, { team: String(9980 + round) }, "pit");
    await photo(page, pit, "q_front", round);
    await photo(page, pit, "q_shooter", round + 50);
    await save(page, pit);
    const kill = await chrome.aim();
    await later(round * 25);
    await kill();
    world.release();
    await restart();
    const kept = await page.evaluate(() => window.phone.kept.value.map(k => [k.id, k.state]));
    assert.ok(!kept.some(([, state]) => state === "trouble"), "nothing is stuck");
  }
  world.trick = () => null;
  await allSent(page);
  assert.equal(world.reports.size, before + 24);
  for (const [id, cycles] of saved) assert.equal(world.reports.get(id)!.report.answers.q_auto, cycles);
  for (const { report } of world.reports.values())
    for (const id of [report.answers.q_front, report.answers.q_shooter].flat()) if (typeof id === "string") assert.ok(world.photos.has(id));
  assert.deepEqual(world.aside, []);
});
