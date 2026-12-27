// What a phone has of the reports of all others: it asks for each of them once, never says that they are newer than they are, and has them
// without signal too.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { clockOf } from "../../src/app/common/times.ts";
import { eventInfo, saveLoaded } from "../../src/server/db/events.ts";
import { makeInvite } from "../../src/server/db/people.ts";
import { keepFix } from "../../src/server/db/reports.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { teamIn } from "../../src/shared/schedule.ts";
import { uuid } from "../../src/shared/text.ts";
import type { FormDoc, PageDoc } from "../../src/shared/types.ts";
import { publishNow, putAway, smallForm, withEvent } from "../help/screens/event.ts";
import { correct, lines, send, until } from "../help/screens/results.ts";
import { begin, chipSays, countAndSave, join, lookAtServer, open, openForm, press, storeApp, TELEOP_ID } from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { untilStored } from "../help/screens/storage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

const AGE = ".state > span", TEAM = "/results/team/9974";
const CYCLES = "[data-question=t_2c829a4ad581] .widget"; // the first tile of src/server/start/team.json: Teleop cycles

/** Everything this window asks for about results from now on. */
function asksOf(page: Page): string[] {
  const asks: string[] = [];
  page.on("request", ask => { if (ask.url().includes("/api/results")) asks.push(new URL(ask.url()).search); });
  return asks;
}
/**
 * The phone has looked at the server so many times and has worked through every answer. It asks again only when it is through with the answer
 * before. So one look more is the sign for that, however long an answer takes.
 */
async function looked(page: Page, times = 1): Promise<void> {
  for (let n = 0; n <= times; n++) await Promise.all([page.waitForRequest("**/api/results?*"), lookAtServer(page)]);
}
/** Without signal it says from when the numbers are: some minute since then, by the real clock. An answer that is still on its way comes first. */
async function saysFromWhen(page: Page, start: number): Promise<void> {
  let age: string | undefined = "";
  for (const end = Date.now() + 20_000; Date.now() < end; await page.waitForTimeout(40)) {
    const now = Date.now(), times = [now];
    for (let time = start; time < now; time += 60_000) times.push(time);
    [age] = await lines(page, AGE);
    if (times.some(time => age === "No signal. These numbers are from " + clockOf(new Date(time)) + ".")) return;
  }
  assert.fail(age + ", and it is " + clockOf(new Date()));
}
/** The next answer from this address stays on its way until somebody lets it go. */
async function holdBack(page: Page, address = "**/api/results?*"): Promise<{ isHeld: Promise<void>; letGo(): void }> {
  const [held, free] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  await page.route(address, async route => {
    const answer = await route.fetch();
    held.resolve();
    await free.promise;
    await route.fulfill({ response: answer }).catch(() => {});
  }, { times: 1 });
  return { isHeld: held.promise, letGo: () => free.resolve() };
}

test("a phone that is opened again asks only for what is new, and without signal it shows what it has and from when", async () => {
  const { page, end } = await begin(here), asks = asksOf(page);
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  await storeApp(page);
  asks.length = 0;
  const start = Date.now();
  await open(page, here.url + TEAM);
  await until(page, AGE, ["Updated just now."]);
  assert.deepEqual([...new Set(asks)], ["?event=2027demo&after=36"], "the 36 reports are here already");

  await here.goDown();
  try {
    await open(page, here.url + TEAM);
    await until(page, CYCLES, ["5, 6 2 matches"]);
    await saysFromWhen(page, start);
  } finally {
    await here.comeBack();
  }
  await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  await until(page, CYCLES, ["6.7 Average of only 3 matches so far"]); // by itself, as soon as there is signal
  await until(page, AGE, ["Updated just now."]);
  await end();
});

test("when one answer gets lost, the phone soon asks once more, and nobody reads for half a minute that there is no signal", async () => {
  const { page, end } = await begin(here);
  await chipSays(page, "All sent");
  await page.route("**/api/results?*", route => route.abort(), { times: 1 });
  await press(page, "Results");
  await page.locator(AGE, { hasText: "No signal." }).waitFor();
  await until(page, AGE, ["Updated just now."]); // by itself the screen looks again only after half a minute
  await chipSays(page, "All sent");
  await end();
});

test("once the server has answered anything, no screen says that it does not, also while this phone is sending", async () => {
  const { page, end } = await openForm(here), { isHeld, letGo } = await holdBack(page, "**/api/reports/*");
  await countAndSave(page, 1);
  await isHeld;
  await page.route("**/api/results?*", route => route.abort());
  await press(page, "Results");
  await page.locator(AGE, { hasText: "No signal." }).waitFor();
  await page.route("**/api/hello", () => {}); // the phone asks whether that was all, so it is not through with sending
  letGo();
  await page.locator(AGE, { hasText: /^Updated just now\./ }).waitFor();
  await end();
});

test("an open screen follows every report: one that comes, is corrected, taken back or left out, or goes to another event", async () => {
  await here.fresh();
  const { page, end } = await begin(here), says = async (words: string) => {
    await lookAtServer(page);
    await until(page, CYCLES, [words]);
  };
  await open(page, here.url + TEAM);
  await says("5, 6 2 matches");
  let report = await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  await says("6.7 Average of only 3 matches so far");
  report = await correct(here, report, { answers: { ...report.answers, [TELEOP_ID]: 1 } });
  await says("4.0 Average of only 3 matches so far");
  report = await correct(here, report, { team: "9975" });
  await says("5, 6 2 matches");
  report = await correct(here, report, { team: "9974", takenBack: true });
  await says("5, 6 2 matches");
  report = await correct(here, report, { takenBack: undefined });
  await says("4.0 Average of only 3 matches so far");
  await keepFix(here.db, { id: uuid(), report: report.id, field: "counted", value: false, was: true, reason: "", by: "Sam" });
  await says("5, 6 2 matches");
  const other = await send(here, { teleop_cycles: 7 }, { match: "qm7", team: "9974", seat: "red1" });
  await says("6.0 Average of only 3 matches so far");
  await correct(here, other, { event: "2027other" });
  await says("5, 6 2 matches");
  await end();
});

test("when nothing is new, nothing is worked out again, also after a report has gone to another event", async () => {
  await here.fresh();
  const moved = await send(here, {}, { match: "qm8", team: "9971", seat: "red1" });
  await correct(here, moved, { event: "2027other" }); // the server names it with every answer from now on
  const { page, end } = await begin(here);
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  await page.evaluate(() => { // the comments are sorted whenever anything about the reports has changed
    const real = Array.prototype.toSorted;
    Array.prototype.toSorted = function (...args) { document.title += " sorted"; return real.apply(this, args); };
  });
  const look = async () => {
    await looked(page);
    return / sorted/.test(await page.title());
  };
  assert.equal(await look(), false);
  await send(here, {}, { match: "qm8", team: "9971", seat: "red1" });
  assert.equal(await look(), true, "or this test would see nothing");
  await end();
});

test("what comes in while an answer is on its way is asked for right after it, and not half a minute later", async () => {
  await here.fresh();
  const { page, end } = await begin(here);
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  const { isHeld, letGo } = await holdBack(page);
  await lookAtServer(page);
  await isHeld;
  await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  await lookAtServer(page);
  letGo();
  await until(page, CYCLES, ["6.7 Average of only 3 matches so far"]);
  await end();
});

test("a phone stores hundreds of reports only when some of them are new, and not at every look at the server", async () => {
  await here.fresh();
  const { page, end } = await begin(here);
  await page.addInitScript(() => {
    const real = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (args[1] === "results") document.documentElement.dataset.stored = String(Number(document.documentElement.dataset.stored ?? 0) + 1);
      return real.apply(this, args);
    };
  });
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  const stored = async () => Number(await page.locator("html").getAttribute("data-stored"));
  await page.locator("html[data-stored]").waitFor({ state: "attached" }); // the first answer after the start is stored, because its time is new
  const before = await stored();
  await looked(page, 5);
  assert.equal(await stored(), before, "five looks without anything new");
  await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  await lookAtServer(page);
  await until(page, CYCLES, ["6.7 Average of only 3 matches so far"]);
  await page.locator("html[data-stored='" + (before + 1) + "']").waitFor({ state: "attached" });
  await looked(page);
  assert.equal(await stored(), before + 1);
  await end();
});

/** The phone comes to a screen with its clock wrong by so many hours. From then on every answer is on its way for a long time. */
async function withClock(hours: number) {
  const page = await here.phone();
  await page.clock.install({ time: Date.now() + hours * 3_600_000 });
  await open(page, here.url);
  await page.fill("[name=code]", "DEMO-DEMO");
  await page.fill("[name=name]", "Clock" + hours);
  await press(page, "Join");
  await press(page, "Start scouting");
  await untilStored(page, ({ results }) => results); // the only answer that this phone gets
  await page.route("**/api/results?*", () => {}); // before the screen asks: an answer after the jump of the clock would be from just now
  await open(page, here.url + "/results");
  await until(page, AGE, ["Updated just now."]);
  return page;
}
/** So much time goes by, but what is on its way gets no older. After a minute the phone would give it up and say that there is no signal. */
async function later(page: Page, ms: number): Promise<void> {
  const TICK = 15_000; // the phone looks at its clock so often, see src/app/phone/bundle.ts
  await page.clock.setSystemTime(await page.evaluate(() => Date.now()) + ms - TICK);
  await page.clock.fastForward(TICK);
}

for (const [hours, words] of [[3, "3 hours ahead"], [-3, "3 hours behind"]] as const)
  test("the age of the numbers goes by the clock of the server, on a phone that is " + words, async () => {
    const start = Date.now(), page = await withClock(hours);
    await later(page, 130_000);
    await until(page, AGE, ["Updated 2 minutes ago."]);
    await page.context().setOffline(true);
    await page.evaluate(() => dispatchEvent(new Event("offline"))); // as the browser of a phone says it
    await saysFromWhen(page, start);
    await page.context().close();
  });

test("numbers from another day say the day", async () => {
  const page = await withClock(0);
  await page.context().setOffline(true);
  await page.clock.fastForward(26 * 3_600_000);
  await page.locator(AGE, { hasText: /^No signal\. These numbers are from \w+ \d+ at \d+:\d\d [AP]M\.$/ }).waitFor();
  await page.context().close();
});

test("a phone that comes out of a pocket asks at once", async () => {
  const { page, end } = await begin(here), asks = asksOf(page);
  await chipSays(page, "All sent");
  await page.waitForTimeout(300);
  asks.length = 0;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  for (const until = Date.now() + 5000; !asks.length && Date.now() < until;) await page.waitForTimeout(20);
  assert.equal(asks.length, 1);
  await end();
});

test("when another event is chosen, nothing of the old one is left, also when its reports were just on their way", async () => {
  await here.fresh();
  const { page, end } = await begin(here);
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  const { isHeld, letGo } = await holdBack(page);
  await lookAtServer(page);
  await isHeld;
  await withEvent(here, {}, async () => {
    await here.db.query("delete from app.reports where event = '2027other'");
    await lookAtServer(page);
    await page.getByText("Getting the reports.").waitFor(); // it knows of the new event, and the answer about the old one is still to come
    await page.evaluate(() => new MutationObserver(() => {
      if (document.querySelector("[data-question]")) document.title += " old numbers";
    }).observe(document.querySelector(".screen-body")!, { childList: true, subtree: true }));
    letGo();
    await page.getByText("Nobody has reported 9974 yet.").waitFor();
    assert.doesNotMatch(await page.title(), /old numbers/);
    await send(here, { teleop_cycles: 2 }, { event: "2027other", match: "qm1", team: "9974", seat: "red1" });
    await lookAtServer(page);
    await until(page, CYCLES, ["2 1 match"]);
  });
  await lookAtServer(page);
  await until(page, CYCLES, ["6.7 Average of only 3 matches so far"]);
  await end();
});

test("a device that becomes an admin gets everything again, now with the names of the scouts", async () => {
  await here.fresh();
  const { page, end } = await begin(here), comments = "[data-question=t_77e920d2e93e] li";
  await open(page, here.url + "/results/board");
  const wanted = [
    ["9973 Q6 Slow to line up", "Sam"], ["9986 Q6 Great in auto", "Theo"], ["9981 Q6 Smooth all match", "Mia"],
    ["9976 Q6 Fast cycles, clean driving", "Priya"], ["9971 Q6 Jammed once, cleared it", "Avery"],
  ];
  await until(page, comments, wanted.map(([words]) => words!));
  const asks = asksOf(page);
  await open(page, here.url + "/open#" + (await makeInvite(here.db, "Sam")));
  await page.fill("[name=name]", "Sam");
  await press(page, "Join");
  await press(page, "Go to Setup");
  await press(page, "Results");
  await press(page, "Event board");
  await until(page, comments, wanted.map(([words, scout]) => words + " " + scout));
  assert.ok(asks.includes("?event=2027demo&after=0"), "or those from before would stay without a name");
  await end();
});

test("a full phone shows everything all the same, says nothing about it, and keeps the room for reports", async () => {
  const page = await here.phone(), asks = asksOf(page);
  await page.addInitScript(() => {
    const real = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (args[1] === "results") throw new DOMException("Full", "QuotaExceededError");
      return real.apply(this, args);
    };
  });
  await join(page, here.url, "Full");
  for (let start = 1; start <= 2; start++) {
    asks.length = 0;
    await open(page, here.url + TEAM);
    await until(page, CYCLES, ["5, 6 2 matches"]);
    assert.equal(asks[0], "?event=2027demo&after=0", "start " + start);
  }
  assert.deepEqual(await lines(page, ".said"), [""]);
  const keys = await page.evaluate(() => new Promise<IDBValidKey[]>(done => {
    const asked = indexedDB.open("scouting");
    asked.onsuccess = () => {
      const all = asked.result.transaction("kv").objectStore("kv").getAllKeys();
      all.onsuccess = () => { asked.result.close(); done(all.result); };
    };
  }));
  assert.ok(keys.includes("reserve") && !keys.includes("results"), keys.join());
  await page.context().close();
});

test("a second window begins with what the first one has, and both follow", async () => {
  await here.fresh();
  const { page, end } = await begin(here);
  await open(page, here.url + TEAM);
  await until(page, CYCLES, ["5, 6 2 matches"]);
  const second = await page.context().newPage(), asks = asksOf(second);
  await open(second, here.url + TEAM);
  await until(second, CYCLES, ["5, 6 2 matches"]);
  assert.equal(asks[0], "?event=2027demo&after=36");
  await send(here, { teleop_cycles: 9 }, { match: "qm7", team: "9974", seat: "red1" });
  for (const one of [second, page]) {
    await lookAtServer(one);
    await until(one, CYCLES, ["6.7 Average of only 3 matches so far"]);
  }
  await end();
});

test("a form that is off the phones keeps its answers on the result screens, and what is missing stays the same", async () => {
  await here.fresh();
  const event = (await eventInfo(here.db, "2027demo"))!, score = { red: 5, blue: 4 };
  const matches = event.matches.slice(0, 6).map(match => ({ ...match, score }));
  await saveLoaded(here.db, "2027demo", { loaded: { ...event, matches }, etags: {} }); // six matches are over, whatever scouts have sent
  await here.db.query("delete from app.reports where match = 'qm3' and seat = 'red1'");
  await publishNow(here, "defense", () => smallForm("Defense", "robot", "yesno"));
  for (const seat of ["red1", "red2", "blue1"] as const)
    await send(here, {}, { match: "qm3", team: teamIn(matches[2]!, seat), seat }, "defense"); // it says nothing about the match report
  for (const slug of ["match", "defense"]) await putAway(here, slug);
  const { page, end } = await begin(here, { seat: null });
  await open(page, here.url + "/results");
  await until(page, AGE, ["Updated just now. 1 report is not in yet."]);
  assert.deepEqual((await lines(page, "thead th")).slice(1, 3), ["Auto cycles Per match", "Teleop cycles Per match"]);
  assert.equal((await lines(page, "tbody tr"))[3], "9974 2 matches 2, 3 5, 6 0 of 2 4, 3 2 1 of 2 matches");
  await end();
});

test("when two scouts disagree, a phone that has followed all day and a new one say it in the same words", async () => {
  await here.fresh();
  const options = [{ id: "o_none", label: "None" }, { id: "o_high", label: "Level 3" }];
  await publishNow(here, "match", (doc: FormDoc) => {
    doc.pages[1]!.items.push({ id: "q_climb_test", type: "choice", label: "Climb", width: "full", column: "climb", options, set: {} });
    return doc;
  });
  await publishNow(here, "team", (doc: PageDoc) => ({ ...doc, items: [{ ...doc.items[0]!, set: { question: "q_climb_test" } }] }));
  const { page, end } = await begin(here), place = { match: "qm7", team: "9974", seat: "red1" } as const;
  await open(page, here.url + TEAM);
  const first = await send(here, { climb: "o_none" }, place);
  await send(here, { climb: "o_high" }, place);
  await lookAtServer(page);
  await until(page, CYCLES, ["None, Level 3 1 of 1 match"]);
  await correct(here, first, { savedAt: new Date().toISOString() }); // the server counts it as the newest now
  await lookAtServer(page);
  const other = await begin(here);
  await open(other.page, here.url + TEAM);
  await until(other.page, CYCLES, ["Level 3, None 1 of 1 match"]);
  await until(page, CYCLES, ["Level 3, None 1 of 1 match"]);
  await other.end();
  await end();
});

test("without an event nothing is asked for", async () => {
  await here.fresh();
  await saveSetting(here.db, "event", null);
  const { page, end } = await begin(here, { seat: null }), asks = asksOf(page);
  await open(page, here.url + "/results");
  await page.getByText("No event is active yet. Ask an admin to choose one.").waitFor();
  assert.deepEqual([asks, await lines(page, AGE)], [[], [""]]);
  await end();
});
