// Sending: nothing is lost, nothing is sent twice for nothing, and "All sent" is only said when the server agrees.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchForm } from "../help/phone/forms.ts";
import {
  allSent, change, chipOf, eventually, hurry, look, openPage, RED1, save, scout, scoutPit, sentence, sentTimes, start, stateOf, tap, until,
} from "../help/phone/scout.ts";
import type { Trick } from "../help/phone/server.ts";
import { stage } from "../help/phone/stage.ts";

const { begin } = stage();

/* ---------- replies that do not count ---------- */

test("a report whose reply was lost is sent again, stored once and then counts as sent", async () => {
  const { world, page } = await begin();
  await hurry(page);
  let lost = 0;
  world.trick = ({ method }) => (method === "PUT" && lost++ < 2 ? "lose" : null);
  const id = await scout(page, "qm1");
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.deepEqual([world.reports.size, sentTimes(world, id), await stateOf(page, id)], [1, 3, "sent"]);
});

for (const trick of ["html", "html 413", "html 502", "nonsense", "wrong id", "wrong revision", "wrong hash", 500, 413] as Trick[]) {
  test("a reply that is not a receipt for this report does not count: " + trick, async () => {
    const { world, page } = await begin();
    await hurry(page);
    world.trick = ({ method }) => (method === "PUT" ? trick : null);
    const id = await scout(page, "qm1");
    await eventually(() => sentTimes(world, id) >= 3);
    assert.notEqual(await stateOf(page, id), "sent");
    assert.notEqual(await chipOf(page), "All sent");
    world.trick = () => null;
    await until(page, () => window.phone.chip.value.text === "All sent");
    assert.equal(await stateOf(page, id), "sent");
    assert.equal((await look(page, id)).trouble, null);
  });
}

for (const trick of ["html", "nonsense", 500] as Trick[]) {
  test("a reply that is not a receipt for this photo does not count: " + trick, async () => {
    const { world, page } = await begin();
    await hurry(page);
    world.trick = ({ method, path }) => (method === "PUT" && path.startsWith("/api/photos/") ? trick : null);
    const { id, photos } = await scoutPit(page, "9975");
    await eventually(() => sentTimes(world, photos[0]!) >= 3);
    assert.equal((await look(page, id)).photos[0]!.state, "waiting");
    assert.notEqual(await chipOf(page), "All sent");
    world.trick = () => null;
    await until(page, () => window.phone.chip.value.text === "All sent");
    assert.equal(world.photos.size, 1);
  });
}

test("a Wi-Fi sign-in page in front of everything means no signal, and nothing counts as sent", async () => {
  const { world, page } = await begin();
  world.trick = () => "html";
  const id = await scout(page, "qm1");
  await until(page, () => !window.phone.online.value);
  assert.deepEqual([await stateOf(page, id), await chipOf(page), world.reports.size], ["waiting", "1 waiting", 0]);
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(() => window.phone.bundle.value!.designs.length), 2, "the forms on the phone stay");
  world.trick = () => null;
  await allSent(page);
  assert.equal(world.reports.size, 1);
});

/* ---------- "All sent" ---------- */

test("All sent appears only after the server has agreed to the whole list, not after the last receipt", async () => {
  const { world, page } = await begin();
  await allSent(page);
  world.trick = ({ path }) => (path === "/api/hello" && world.reports.size ? "hold" : null);
  const id = await scout(page, "qm1");
  await until(page, () => window.phone.kept.value[0]!.state === "sent");
  await eventually(() => world.holding() > 0);
  assert.equal(await stateOf(page, id), "sent");
  assert.equal(await chipOf(page), "Checking");
  world.release();
  await until(page, () => window.phone.chip.value.text === "All sent");
});

test("when the server cannot compare lists, reports still go, but nobody says All sent", async () => {
  const { world, page } = await begin();
  await hurry(page);
  await allSent(page);
  world.trick = ({ path }) => (path === "/api/hello" ? 500 : null);
  await scout(page, "qm1");
  await until(page, () => window.phone.kept.value[0]!.state === "sent");
  const calls = world.calls.length;
  await eventually(() => world.calls.length >= calls + 3);
  assert.equal(await chipOf(page), "Checking");
  world.trick = () => null;
  await until(page, () => window.phone.chip.value.text === "All sent");
});

test("a phone with nothing to send says All sent after its first contact, and No signal without one", async () => {
  const { world, page } = await begin();
  await until(page, () => window.phone.chip.value.text === "All sent");
  world.trick = () => "cut";
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text === "No signal");
});

test("a form that was never saved is no reason to say All sent, and the server hears which ones there are", async () => {
  const { world, page } = await begin(), id = await scout(page, "qm1", 3), draft = await start(page, { ...RED1, match: "qm2" });
  await tap(page, draft, "q_auto", 6);
  await allSent(page);
  const heard = () => world.hellos.at(-1)!.begun.map(({ match, seat }) => match + " " + seat);
  assert.deepEqual([await chipOf(page), heard()], ["1 not finished", ["qm2 red1"]]);
  await change(page, id); // a correction that was not saved is left behind just as easily
  await tap(page, id, "q_auto", 4);
  await allSent(page);
  assert.deepEqual([await chipOf(page), heard().sort()], ["2 not finished", ["qm1 red1", "qm2 red1"]]);
  await save(page, id);
  await save(page, draft);
  await allSent(page);
  assert.deepEqual([await chipOf(page), heard()], ["All sent", []]);
});

/* ---------- one thing that fails ---------- */

test("a report the server fails with never holds up the others, and goes through when the fault is gone", async () => {
  const { world, page } = await begin();
  await hurry(page);
  const bad: string[] = [];
  world.trick = ({ method, path }) => (method === "PUT" && (!bad.length || path.endsWith(bad[0]!)) ? 500 : null);
  bad.push(await scout(page, "qm1"));
  const good = [await scout(page, "qm2"), await scout(page, "qm3"), (await scoutPit(page, "9975")).id];
  await until(page, () => window.phone.kept.value.filter(k => k.state === "sent").length === 3);
  await until(page, () => window.phone.chip.value.text === "1 waiting");
  assert.deepEqual(good.map(id => world.reports.has(id)), [true, true, true]);
  await until(page, () => /It is safe on this phone/.test(window.phone.kept.value.at(-1)!.trouble ?? ""));
  world.trick = () => null;
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.ok(world.reports.has(bad[0]!));
});

test("a photo that breaks the connection every time does not hold up the photos behind it, not even until the next try", async () => {
  const { world, page } = await begin("?retry=600000&longest=600000"); // nothing is tried again by itself
  let bad = "";
  world.trick = ({ method, path }) => (method === "PUT" && path.startsWith("/api/photos/") && (bad ||= path) === path ? "cut" : null);
  await scoutPit(page, "9975", ["q_front", "q_shooter", "q_intake"]);
  await until(page, () => window.phone.kept.value[0]!.photos.filter(p => p.state === "sent").length === 2);
  world.trick = () => null;
  await allSent(page);
  assert.equal(world.photos.size, 3);
});

test("a photo that brings the whole server down goes behind the others at the next try", async () => {
  const { world, page } = await begin();
  await hurry(page);
  let bad = "", down = false;
  world.trick = ({ method, path }) => {
    if (method !== "PUT" || !path.startsWith("/api/photos/")) return down && (down = false, true) ? "cut" : null;
    if ((bad ||= path) !== path) return null;
    down = true; // the next call finds nobody
    return "cut";
  };
  await scoutPit(page, "9975", ["q_front", "q_shooter", "q_intake"]);
  await until(page, () => window.phone.kept.value[0]!.photos.filter(p => p.state === "sent").length === 2);
});

test("a reply that takes too long does not hold up the next report", async () => {
  const { world, page } = await begin();
  await hurry(page, { reply: 300 });
  let slow = "";
  world.trick = ({ method, path }) => (method === "PUT" && (slow ||= path) === path ? "hold" : null);
  await scout(page, "qm1");
  await scout(page, "qm2");
  await until(page, () => window.phone.kept.value[0]!.state === "sent");
  assert.equal(world.reports.size, 2);
  world.trick = () => null;
  world.release();
  await until(page, () => window.phone.chip.value.text === "All sent");
});

test("a long list on a slow connection gets the time it needs", async () => {
  const { world, page, phone } = await begin("?reply=400");
  for (let n = 1; n <= 30; n++) await scout(page, "qm" + n);
  await allSent(page);
  const slow = await phone.newCDPSession(page), most = { offline: false, latency: 0, downloadThroughput: -1 };
  await slow.send("Network.enable");
  await slow.send("Network.emulateNetworkConditions", { ...most, uploadThroughput: 10_000 }); // the list alone needs a second
  const late = await scout(page, "qm31");
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.ok(world.reports.has(late));
});

test("a report does not wait for a slow download of new forms", async () => {
  const { world, page } = await begin();
  await allSent(page);
  await world.publish("match", { ...matchForm, title: "Match, new" });
  world.trick = ({ path }) => (path === "/api/bundle" ? "hold" : null);
  const id = await scout(page, "qm1");
  await eventually(() => world.reports.has(id));
  world.release();
  await until(page, () => window.phone.bundle.value!.designs[0]!.live.number === 2);
});

/** Two match reports, one of them corrected, and a pit report with two photos. At one call the network fails. Gives the number of calls. */
async function dayWithLoss(broken: number, how: Trick | null): Promise<number> {
  const { world, page, phone } = await begin("?retry=15&longest=60"), story = "call " + broken + ", " + how;
  let calls = 0;
  world.trick = () => (calls++ === broken ? how : null);
  const first = await scout(page, "qm1", 1), pit = await scoutPit(page, "9975", ["q_front", "q_shooter"]);
  await change(page, first);
  await tap(page, first, "q_auto", 2);
  await save(page, first);
  const second = await scout(page, "qm2", 5);
  await until(page, () => window.phone.chip.value.text === "All sent");
  const reports = [first, second, pit.id].map(id => world.reports.get(id)?.report);
  assert.deepEqual(reports.map(r => [r?.revision, r?.answers.q_auto]), [[2, 2], [1, 5], [1, undefined]], story);
  assert.deepEqual([[...world.photos.keys()].sort(), world.aside, world.strangers], [pit.photos.sort(), [], []], story);
  assert.deepEqual(await page.evaluate(() => window.phone.kept.value.map(k => k.state)), ["sent", "sent", "sent"], story);
  await phone.close();
  return calls;
}

test("whichever call is lost, on the way there or back, everything arrives", async t => {
  const calls = await dayWithLoss(-1, null), days: (() => Promise<number>)[] = [];
  for (let n = 0; n < calls; n++) for (const how of ["cut", "lose"] as const) days.push(() => dayWithLoss(n, how));
  t.diagnostic(days.length + " days");
  const line = async () => { for (let next = days.shift(); next; next = days.shift()) await next(); };
  await Promise.all([line(), line(), line(), line(), line(), line()]);
});

/* ---------- signing in ---------- */

test("a sign-in that is no longer good pauses sending, deletes nothing and never stops saving", async () => {
  const { world, page } = await begin();
  await hurry(page, { quiet: 60_000 });
  await allSent(page);
  world.devices.clear();
  const first = await scout(page, "qm1");
  await until(page, () => window.phone.chip.value.text === "Join again to send");
  assert.equal(await page.evaluate(() => window.phone.chip.value.tone), "stop");
  const second = await scoutPit(page, "9975");
  await page.reload();
  await until(page, () => window.phone.chip.value.text === "Join again to send");
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await page.evaluate(() => window.phone.session.value), "ready", "the phone goes on working");
  assert.equal(await page.evaluate(() => window.phone.kept.value.length), 2);
  assert.equal(sentTimes(world, first) + sentTimes(world, second.id), 0, "nothing is sent one by one while nobody is signed in");
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.deepEqual([world.reports.size, world.photos.size], [2, 1]);
});

test("when the sign-in goes in the middle of a pass, nothing more is tried", async () => {
  const { world, page } = await begin();
  world.trick = () => "cut";
  for (const match of ["qm1", "qm2", "qm3"]) await scout(page, match);
  world.trick = ({ method }) => {
    if (method === "PUT") world.devices.clear();
    return null;
  };
  world.calls = [];
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text === "Join again to send");
  assert.equal(world.calls.filter(c => c.method === "PUT").length, 1);
});

test("joining again in one window is enough for the other one", async () => {
  const { world, page, phone, address } = await begin(), other = await openPage(phone, address);
  await allSent(other);
  world.devices.clear();
  for (const one of [page, other]) {
    await one.evaluate(() => window.phone.send());
    await until(one, () => window.phone.chip.value.text === "Join again to send");
  }
  await page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
  await until(other, () => window.phone.chip.value.text === "All sent");
});

test("an old answer that comes after somebody has joined again does not stop the sending", async () => {
  const { world, page } = await begin();
  await allSent(page);
  world.devices.clear();
  for (const late of ["/api/hello", "/api/bundle"]) {
    let isFirst = true;
    world.trick = ({ path }) => (path === late && isFirst ? ((isFirst = false), "hold") : null);
    await page.evaluate(late => { late === "/api/hello" ? window.phone.send() : void window.phone.refresh(); }, late);
    await eventually(() => world.holding() === 1); // it says that nobody is signed in, but it takes long
    await page.evaluate(() => window.phone.join("DEMO-DEMO", "Avery"));
    world.release();
    await page.waitForTimeout(500);
    assert.equal(await chipOf(page), "All sent", late);
    world.devices.clear();
  }
});

test("a sign-in page that answers 401 in HTML is no reason to join again", async () => {
  const { world, page } = await begin();
  await allSent(page);
  world.trick = () => "html 401";
  await scout(page, "qm1");
  await until(page, () => !window.phone.online.value);
  assert.equal(await chipOf(page), "1 waiting");
});

/* ---------- saving while sending ---------- */

test("what the scout corrects while the report is on its way still waits after the reply, and then goes too", async () => {
  const { world, page } = await begin();
  await allSent(page);
  world.trick = ({ method }) => (method === "PUT" ? "hold" : null);
  const id = await scout(page, "qm1", 3);
  await eventually(() => world.holding() > 0);
  assert.equal(await stateOf(page, id), "sending");
  await change(page, id);
  await tap(page, id, "q_auto", 4);
  await save(page, id);
  const seen = await page.evaluate(id => { // from the moment the reply comes, whatever the app shows
    const seen: string[] = [], { hands, chip } = window.phone, look = () => seen.push(hands.look(id).state, chip.value.text);
    Object.assign(window, { seen, stop: setInterval(look, 0) });
  }, id).then(() => () => page.evaluate(() => (window as unknown as { seen: string[] }).seen));
  world.release();
  await eventually(() => world.reports.get(id)!.report.revision === 2);
  assert.ok(!(await seen()).some(s => s === "sent" || s === "All sent"), "only revision 1 has a receipt");
  world.release();
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.deepEqual([world.reports.get(id)!.report.answers.q_auto, sentTimes(world, id)], [4, 2]);
});

test("a draft is never sent, also not the correction of a report", async () => {
  const { world, page } = await begin(), id = await scout(page, "qm1", 3);
  await start(page, { match: "qm2", team: "9972", seat: "red1" });
  await change(page, id);
  await tap(page, id, "q_auto", 9);
  await allSent(page);
  assert.deepEqual([...world.reports.values()].map(r => [r.report.match, r.report.answers.q_auto]), [["qm1", 3]]);
});

test("the clock of the phone never decides which answer counts", async () => {
  const { world, page } = await begin();
  await page.clock.setFixedTime(new Date("2031-05-01T12:00:00Z"));
  const id = await scout(page, "qm1", 3);
  await allSent(page);
  await page.clock.setFixedTime(new Date("2019-05-01T12:00:00Z")); // somebody put the clock right, or wrong
  await change(page, id);
  await tap(page, id, "q_auto", 4);
  await save(page, id);
  await allSent(page);
  const { report } = world.reports.get(id)!;
  assert.deepEqual([report.answers.q_auto, report.revision, report.savedAt.slice(0, 4)], [4, 2, "2019"]);
  const newer = await scout(page, "qm2");
  assert.equal((await page.evaluate(() => window.phone.kept.value[0]!.id)), newer, "the newest is first, whatever the clock says");
});

/* ---------- what the server lost ---------- */

test("a restored backup gets back all it lost: first the forms, then reports, then photos in the order of the questions", async () => {
  const { world, page } = await begin(), early = await scout(page, "qm1", 1);
  await allSent(page);
  const backup = world.backup();
  await world.publish("match", { ...matchForm, title: "Match, new" });
  await world.publish("pit", { ...world.designs[1]!.live.doc, title: "Pit, new" } as never);
  await page.evaluate(() => window.phone.refresh());
  const late = await scout(page, "qm2", 2), pit = await scoutPit(page, "9975", ["q_intake", "q_shooter", "q_front"]);
  await change(page, early);
  await tap(page, early, "q_auto", 7);
  await save(page, early);
  await allSent(page);

  world.restore(backup);
  world.calls = [];
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text !== "All sent");
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.deepEqual([early, late, pit.id].map(id => world.reports.get(id)!.report.answers.q_auto ?? null), [7, 2, null]);
  assert.deepEqual([world.photos.size, world.versions.size, world.strangers], [3, 4, []]);
  const order = world.calls.filter(c => c.method === "PUT").map(c => c.path.split("/")[2]);
  assert.deepEqual(order, ["versions", "versions", "reports", "reports", "reports", "photos", "photos", "photos"]);
  const photos = world.calls.filter(c => c.path.startsWith("/api/photos/")).map(c => c.path.split("/")[3]);
  assert.deepEqual(photos, pit.photos.toReversed(), "front, shooter, intake");
  assert.equal(world.mostAtOnce, 1);
});

test("a form the server lost is handed back soon, also when that fails at first", async () => {
  const { world, page } = await begin("?retry=15&longest=60");
  await scout(page, "qm1");
  await allSent(page);
  const [lost] = world.versions.keys();
  world.versions.delete(lost!);
  let failed = 0;
  world.trick = ({ path }) => (path === "/api/versions/" + lost && !failed++ ? 500 : null);
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text !== "All sent");
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.ok(world.versions.has(lost!));
});

test("a photo file or a report the server has lost is sent again without anybody asking", async () => {
  const { world, page } = await begin(), pit = await scoutPit(page, "9975", ["q_front", "q_shooter"]), other = await scout(page, "qm1");
  await allSent(page);
  world.photos.delete(pit.photos[0]!);
  world.reports.delete(other);
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text !== "All sent");
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.deepEqual([world.photos.size, world.reports.size, sentTimes(world, pit.photos[1]!)], [2, 2, 1]);
});

/* ---------- when the server has something else ---------- */

test("when the server has a newer copy, a correction is not shown as sent, and saving it again makes it count", async () => {
  const { world, page } = await begin(), id = await scout(page, "qm1", 3);
  await allSent(page);
  const held = world.reports.get(id)!;
  world.reports.set(id, { ...held, hash: "f".repeat(64), report: { ...held.report, revision: 5 } });
  await change(page, id);
  await tap(page, id, "q_auto", 4);
  await save(page, id);
  await until(page, () => window.phone.chip.value.text === "1 needs attention");
  assert.match((await look(page, id)).trouble!, /The server has a newer copy/);
  assert.equal(world.reports.get(id)!.report.revision, 5, "the server keeps what it has");
  await change(page, id);
  await save(page, id);
  await allSent(page);
  assert.deepEqual([world.reports.get(id)!.report.revision, world.reports.get(id)!.report.answers.q_auto], [6, 4]);
});

test("a report the server has set aside is on the server, and the scout reads the reason", async () => {
  const { world, page } = await begin(), id = await scout(page, "qm1");
  await allSent(page);
  world.reports.get(id)!.installation = "another phone";
  await change(page, id);
  await save(page, id);
  await allSent(page);
  const { state, trouble } = await look(page, id);
  assert.deepEqual([state, trouble, world.aside.length], ["trouble", "Another phone made this report.", 1]);
});

/* ---------- when it goes by itself ---------- */

test("reports go by themselves when the signal comes back", async () => {
  const { world, page, phone } = await begin();
  await allSent(page);
  await phone.setOffline(true);
  await until(page, () => window.phone.chip.value.text === "No signal");
  await scout(page, "qm1");
  await scout(page, "qm2");
  await until(page, () => window.phone.chip.value.text === "2 waiting");
  await phone.setOffline(false);
  await until(page, () => window.phone.chip.value.text === "All sent");
  assert.equal(world.reports.size, 2);
});

test("the app tries again by itself when the browser does not notice that the server was away", async () => {
  const { world, page } = await begin();
  await hurry(page);
  world.trick = () => "cut";
  await scout(page, "qm1");
  await until(page, () => window.phone.chip.value.text === "1 waiting" && !window.phone.online.value);
  world.trick = () => null;
  await until(page, () => window.phone.chip.value.text === "All sent");
});

test("while everything is sent the app still looks at the server from time to time and gets new forms", async () => {
  const { world, page } = await begin();
  await hurry(page);
  await allSent(page);
  await world.publish("match", { ...matchForm, title: "Match, new" });
  await until(page, () => window.phone.bundle.value!.designs[0]!.live.number === 2);
});

/* ---------- joining ---------- */

test("a wrong code or no signal gives a sentence, and nothing is lost by it", async () => {
  const { world, page } = await begin();
  assert.equal(await sentence(page, () => window.phone.join("NOPE-NOPE", "Avery")), "That is not the team code. Check it with an admin.");
  assert.equal(await sentence(page, () => window.phone.join("DEMO-DEMO", "  ")), "Type your first name.");
  world.trick = () => "cut";
  const told = await sentence(page, () => window.phone.join("DEMO-DEMO", "Avery"));
  assert.equal(told, "The server does not answer. Check the signal and try again.");
  assert.equal(await page.evaluate(() => window.phone.session.value), "ready");
});
