// The list of reports for admins: what stands in a line, finding one, the way back to it, and reports that lie in the wrong event.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { eventInfo, saveTyped } from "../../src/server/db/events.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { fixAs, lookAgain, minutesAgo, openReports, phoneOf } from "../help/screens/reports.ts";
import { press, settled, shows, TELEOP_ID, title } from "../help/screens/scout.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

/** Three minutes ago can be yesterday. */
const WHEN = "(today|\\w+ \\d+) at \\d+:\\d\\d [AP]M";
const lines = async (page: Page): Promise<string[]> => (await page.locator("li a").allInnerTexts()).map(text => text.replace(/\s+/g, " ").trim());
const find = (page: Page, text: string) => page.getByRole("searchbox", { name: "Find" }).fill(text);
const says = (page: Page, what: string | RegExp) => shows(page, ".parts > [role=status]", what);
const eventsOf = async (ids: string[]) =>
  (await here.db.query("select event from app.reports where id = any($1) order by array_position($1, id)", [ids])).map(row => row.event);

test("every report of the active event has a line, the newest first, with what is special about it", async () => {
  const [avery, mia] = [await phoneOf(here, "Avery"), await phoneOf(here, "Mia")], page = await here.admin();
  await avery.save({}, { savedAt: minutesAgo(3) });
  await openReports(page, here.url);
  await says(page, "37 reports");
  assert.match((await lines(page))[0]!, new RegExp("^Q9 Red 2 9978 Static Shock Avery " + WHEN + "$"));
  await mia.save({ teleop_cycles: 2.5 }, { savedAt: minutesAgo(2) });
  await mia.save({}, { match: "qm10", seat: "blue1", team: "9999", outcome: "no_show", savedAt: minutesAgo(1) });
  await mia.save({}, { match: null, seat: null, team: "9971" }, "pit");
  await lookAgain(page);
  await says(page, "40 reports");
  const [pit, away, odd, first] = await lines(page);
  assert.match(pit!, new RegExp("^Pit 9971 Gear Grinders Mia " + WHEN + "$"));
  assert.match(away!, new RegExp("^Q10 Blue 1 9999 Mia " + WHEN + " Did not play$"));
  assert.match(odd!, /^Q9 Red 2 9978 .* [AP]M 1 answer does not fit, also reported by Avery$/);
  assert.match(first!, / [AP]M Also reported by Mia$/);
  await page.context().close();
});

test("where there is room a line has the first answers of its report, so that a wrong number is seen at once", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin({ viewport: { width: 1280, height: 800 } });
  const wrong = await mia.save({ auto_cycles: 2, teleop_cycles: 90 });
  await mia.save({ teleop_cycles: 3 }, { match: "qm10", outcome: "no_show" });
  await openReports(page, here.url);
  await shows(page, "li:nth-child(2) .answers", "Auto cycles 2 Teleop cycles 90 Broke down? No");
  assert.equal(await page.locator("li:nth-child(1) .answers").innerText(), "", "a robot that did not play has none");
  await page.locator("li:nth-child(2) a").click();
  await title(page, /^Q9/);
  await fixAs(page, wrong, `answers.${TELEOP_ID}`, 9, 90);
  await press(page, "Back to all reports");
  await shows(page, "li:nth-child(2) .answers", "Auto cycles 2 Teleop cycles 9 Broke down? No");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.locator(".answers:visible").count(), 0);
  await page.context().close();
});

test("the teams stand below each other, whatever the robot before them is called", async () => {
  const page = await here.admin(), starts = new Set<number>();
  await openReports(page, here.url);
  await says(page, "36 reports");
  for (const seat of ["Red 1", "Red 2", "Blue 1", "Blue 3"])
    starts.add(await page.locator("li", { hasText: seat }).first().locator(".pill + span").evaluate(team => team.getBoundingClientRect().left));
  assert.equal(starts.size, 1, [...starts].join());
  await page.context().close();
});

test("the key for searching closes the keyboard of a phone, and on a laptop the box keeps the focus", async () => {
  for (const [options, isOpen] of [[{ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, false], [{ viewport: { width: 1280, height: 800 } }, true]] as const) {
    const page = await here.admin(options);
    await openReports(page, here.url);
    await find(page, "avery");
    await page.keyboard.press("Enter");
    await says(page, "6 of 36 reports");
    assert.equal(await page.evaluate(() => document.activeElement!.matches("input")), isOpen);
    await page.context().close();
  }
});

test("a team, a scout and a match are found however they are typed, and two buttons show what is odd", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin();
  await mia.save({ teleop_cycles: 2.5 });
  await mia.save({}, { match: "sf3m1", takenBack: true });
  await fixAs(page, await mia.save({}, { match: "qm10" }), "counted", false, true);
  await openReports(page, here.url);
  for (const [typed, found] of [["9971", "2 of 39 reports"], ["avery", "6 of 39 reports"], ["q 3", "6 of 39 reports"], ["semifinal 3", "1 of 39 reports"], ["q3 avery", "1 of 39 reports"]] as const) {
    await find(page, typed);
    await says(page, found);
  }
  await find(page, "nobody");
  await says(page, "Nothing fits.");
  await find(page, "");
  await button(page, "Left out (2)").click();
  await says(page, "2 of 39 reports");
  assert.deepEqual((await lines(page)).map(line => line.split("M ").at(-1)), ["Left out", "Taken back by Mia"]);
  await button(page, "Needs a look (1)").click();
  assert.match((await lines(page)).join(), /^Q9 .* 1 answer does not fit$/);
  await button(page, "Needs a look (1)").click();
  await says(page, "39 reports");
  await page.context().close();
});

test("Setup counts the reports that need a look and leads to exactly those, and to all of them from its tables", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin(), report = await mia.save({ teleop_cycles: 2.5 });
  await lookAgain(page);
  await page.getByRole("link", { name: "1 report needs a look. Reports" }).click();
  await title(page, "Reports");
  await says(page, "1 of 37 reports");
  await page.locator("li a").click();
  await press(page, "Back to all reports");
  await says(page, "1 of 37 reports");
  await press(page, "Setup");
  await press(page, "All reports");
  await says(page, "37 reports");
  await button(page, "Needs a look (1)").click();
  await fixAs(page, report, "counted", false, true);
  await lookAgain(page);
  await says(page, "There is none any more.");
  await button(page, "Needs a look (0)").click();
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Reports", "the button is gone, and the keyboard has a new place");
  await page.context().close();
});

test("of many reports the first 50 are shown, and all of them with one tap", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin();
  for (let n = 0; n < 24; n++) await mia.save({}, { match: "qm" + (n + 1), savedAt: minutesAgo(200 + n) });
  await openReports(page, here.url);
  await says(page, "60 reports");
  assert.equal(await page.locator("li a").count(), 50);
  await press(page, "Show all 60");
  assert.equal(await page.locator("li a").count(), 60);
  assert.match(await page.evaluate(() => document.activeElement!.textContent!), /^\s*Q15/, "the keyboard goes on where the new lines begin");
  assert.equal(await page.getByRole("button", { name: /^Show all/ }).count(), 0);
  await page.context().close();
});

test("the way back from a report keeps the event, the search and the place in the list, and any other way forgets them", async () => {
  const page = await here.admin(), top = () => page.locator(".screen-body").evaluate(body => body.scrollTop);
  await openReports(page, here.url);
  await find(page, "avery");
  await says(page, "6 of 36 reports");
  await page.setViewportSize({ width: 390, height: 500 });
  await page.locator("li a", { hasText: "Q2" }).scrollIntoViewIfNeeded();
  const before = await top();
  assert.ok(before > 0);
  await page.locator("li a", { hasText: "Q2" }).click();
  await title(page, /^Q2, Red 2, 9988$/);
  await press(page, "Back to all reports");
  await says(page, "6 of 36 reports");
  assert.equal(await page.getByRole("searchbox", { name: "Find" }).inputValue(), "avery");
  assert.equal(await top(), before);
  assert.match(await page.evaluate(() => document.activeElement!.textContent!), /^\s*Q2/, "the keyboard stands on the line that was open");
  await page.locator("li a", { hasText: "Q2" }).click();
  await title(page, /^Q2, /);
  await page.goBack();
  await settled(page);
  assert.deepEqual([await page.getByRole("searchbox", { name: "Find" }).inputValue(), await top()], ["avery", before]);
  await press(page, "Setup");
  await page.goBack();
  await says(page, "36 reports");
  await page.context().close();
});

test("a slow answer about one event is never shown as the reports of another one", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/reports?event=2027demo", async route => { await slow.promise; await route.continue(); });
  await openReports(page, here.url);
  await says(page, "Asking the server");
  await page.getByLabel("Event").selectOption({ label: "Practice" });
  await says(page, "There are no reports in this event yet.");
  await Promise.all([page.waitForResponse("**/api/admin/reports?event=2027demo"), slow.resolve()]);
  await page.waitForTimeout(100);
  assert.equal(await page.locator(".parts > [role=status]").innerText(), "There are no reports in this event yet.");
  await page.context().close();
});

/** Everything that stands in the list from now on, also when it is gone a moment later. */
const watchList = (page: Page) => page.evaluateHandle(() => {
  const list = document.querySelector("main")!, seen: string[] = [];
  new MutationObserver(() => seen.push(list.innerText)).observe(list, { childList: true, characterData: true, subtree: true });
  return seen;
});

async function thereAndBack(page: Page): Promise<void> {
  await page.locator("li a").first().click();
  await title(page, /^Q9/);
  await press(page, "Back to all reports");
}
for (const [when, goOn] of [["", async () => {}], [", also when a report was opened meanwhile", thereAndBack]] as const)
  test("an answer that comes late puts no older lines over newer ones, and does not say that the server is gone" + when, async () => {
    const mia = await phoneOf(here, "Mia"), page = await here.admin(), slow = Promise.withResolvers<void>();
    let looks = 0; // the list looks when it opens, and once more when the state of the setup is here
    await page.route("**/api/admin/reports?*", async route => {
      const turn = ++looks, response = await route.fetch();
      if (turn <= 2) await slow.promise;
      await (turn === 2 ? route.abort() : route.fulfill({ response }));
    });
    await openReports(page, here.url);
    while (looks < 2) await page.waitForTimeout(20);
    await mia.save({});
    await lookAgain(page);
    await says(page, "37 reports");
    await goOn(page);
    const seen = await watchList(page);
    slow.resolve();
    await mia.save({});
    await lookAgain(page);
    await says(page, "38 reports"); // this was asked for later, so both late answers are here too
    assert.doesNotMatch((await seen.jsonValue()).join(), /36 reports|does not answer/);
    await page.context().close();
  });

test("a late answer about one event does not take away the words that the server has not answered about another one", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>(), practice = "**/api/admin/reports?event=practice";
  await page.route("**/api/admin/reports?event=2027demo", async route => { await slow.promise; await route.continue(); });
  await page.route(practice, route => route.abort());
  await openReports(page, here.url);
  await page.getByLabel("Event").selectOption({ label: "Practice" });
  await page.getByText("The server does not answer. Check the signal and try again.").waitFor();
  const seen = await watchList(page);
  slow.resolve();
  await page.unroute(practice);
  await lookAgain(page);
  await says(page, "There are no reports in this event yet."); // this was asked for later, so the late answers are here too
  assert.doesNotMatch((await seen.jsonValue()).join(), /Asking the server/);
  await page.context().close();
});

test("reports that went to Practice while the event was going on are moved, after a question that says whose they are", async () => {
  const [mia, theo] = [await phoneOf(here, "Mia"), await phoneOf(here, "Theo")], page = await here.admin({ timezoneId: "UTC" });
  const old = await mia.save({}, { event: "practice", savedAt: minutesAgo(8 * 24 * 60) }), late: string[] = [];
  for (const [n, phone] of [mia, theo, mia].entries()) late.push((await phone.save({}, { event: "practice", match: "qm" + (n + 1), savedAt: minutesAgo((3 - n) / 10) })).id);
  await openReports(page, here.url);
  assert.equal(await page.locator("[aria-label='In the wrong event']").count(), 0, "they are where they belong");
  await page.getByLabel("Event").selectOption({ label: "Practice" });
  await says(page, "4 reports");
  await shows(page, "[aria-label='In the wrong event']", "3 of these reports were saved after Demo event had begun, but in Practice. Move to Demo event");
  await button(page, "Move to Demo event").click();
  await shows(page, ".confirm p", new RegExp("^Move 3 reports to Demo event, to count there\\? Saved by Mia and Theo, the first one " + WHEN + "\\.$"));
  await button(page, "Leave it so").click();
  await find(page, "mia");
  await says(page, "3 of 4 reports");
  await button(page, "Move to Demo event").click();
  await sayYes(page, "Move 2 reports");
  await shows(page, ".said", "2 reports are in Demo event now.");
  await find(page, "");
  await shows(page, "[aria-label='In the wrong event']", "1 of these reports was saved after Demo event had begun, but in Practice. Move to Demo event");
  assert.deepEqual(await eventsOf([old.id, ...late]), ["practice", "2027demo", "practice", "2027demo"]);
  await page.context().close();
});

async function toName(page: Page): Promise<void> {
  await press(page, "My reports");
  await press(page, "Change name");
}
async function backToList(page: Page): Promise<void> {
  await press(page, "Setup");
  await press(page, "All reports");
  await page.getByRole("searchbox", { name: "Find" }).focus();
}
for (const [where, goOn] of [["is at work on another screen by then", toName], ["has come back to the list by then and types", backToList]] as const)
  test("reports that are still being moved do not take the keyboard from somebody who " + where, async () => {
    const page = await here.admin({ timezoneId: "UTC" }), slow = Promise.withResolvers<void>();
    await (await phoneOf(here, "Mia")).save({}, { event: "practice", match: "qm1" });
    await openReports(page, here.url);
    await page.getByLabel("Event").selectOption({ label: "Practice" });
    await page.route("**/api/admin/fixes/*", async route => { await slow.promise; await route.continue(); });
    await button(page, "Move to Demo event").click();
    await sayYes(page, "Move 1 report");
    await goOn(page);
    slow.resolve();
    await shows(page, ".said", "1 report is in Demo event now."); // it would rest in the same moment, and nothing on the screen keeps the focus then
    await settled(page);
    assert.equal(await page.evaluate(() => document.activeElement!.matches("input")), true);
    await page.context().close();
  });

test("reports in the event before are named in Setup, which leads to the button that moves them", async () => {
  const [mia, noa] = [await phoneOf(here, "Mia"), await phoneOf(here, "Noa")], page = await here.admin(), moves = "[aria-label='In the wrong event']";
  await mia.save({}, { event: "practice" });
  await noa.save({}, { event: "practice", savedAt: minutesAgo(5 * 60) }); // before the first match of the demo event was near
  await noa.save({}, { event: "practice", match: "qm1", savedAt: minutesAgo(90) }); // half an hour before it, so she has only tried the form
  await lookAgain(page);
  await page.getByRole("link", { name: "1 report from Demo event went to Practice, so it does not count here. Move it. Reports" }).click();
  await title(page, "Reports");
  await says(page, "3 reports");
  await shows(page, moves, "1 of these reports was saved after Demo event had begun, but in Practice. Move to Demo event");
  await page.locator("select").selectOption({ label: "Demo event" });
  await says(page, "36 reports");
  await page.locator("li a").first().click();
  await title(page, /^Q6/);
  await page.goBack();
  await says(page, "36 reports"); // the address still names the other event, and somebody has picked this one since
  await page.context().close();
});

test("before there is a schedule only what was seen in the pits is to be moved, because a match in Practice was only a try", async () => {
  const demo = (await eventInfo(here.db, "2027demo"))!, mia = await phoneOf(here, "Mia"), page = await here.admin();
  await saveTyped(here.db, { ...demo, key: "2027next", name: "Next event", matches: [] });
  await saveSetting(here.db, "event", "2027next");
  const tried = await mia.save({}, { event: "practice" }), pit = await mia.save({}, { event: "practice", match: null, seat: null }, "pit");
  await openReports(page, here.url);
  await page.getByLabel("Event").selectOption({ label: "Practice" });
  await says(page, "2 reports");
  await shows(page, "[aria-label='In the wrong event']", "1 of these reports was saved after Next event had begun, but in Practice. Move to Next event");
  await button(page, "Move to Next event").click();
  await sayYes(page, "Move 1 report");
  await shows(page, ".said", "1 report is in Next event now.");
  assert.deepEqual(await eventsOf([tried.id, pit.id]), ["practice", "2027next"]);
  await page.context().close();
});

test("a report that is moved a second time needs no look, because its scout has said nothing new", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin(), demo = (await eventInfo(here.db, "2027demo"))!;
  await mia.save({}, { event: "practice" });
  await saveTyped(here.db, { ...demo, key: "2027next", name: "Next event" });
  for (const [active, from, to] of [["2027next", "Practice", "Next event"], ["2027demo", "Next event", "Demo event"]] as const) {
    await saveSetting(here.db, "event", active);
    await openReports(page, here.url);
    await page.locator("option:first-child", { hasText: to }).waitFor({ state: "attached" }); // the phone has heard which one is active now
    await page.getByLabel("Event").selectOption({ label: from });
    await button(page, "Move to " + to).click();
    await sayYes(page, "Move 1 report");
    await shows(page, ".said", "1 report is in " + to + " now.");
  }
  await page.getByLabel("Event").selectOption({ label: "Demo event" });
  await says(page, "37 reports");
  await shows(page, "li:nth-child(1)", /^Q9 Red 2 9978 .* 1 correction$/);
  assert.equal(await page.getByRole("button", { name: /^Needs a look/ }).count(), 0);
  await page.context().close();
});

test("when the signal is lost in the middle of a move, the rest is still offered, and nothing is ever moved to Practice", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin({ timezoneId: "UTC" });
  for (const n of [1, 2]) await mia.save({}, { event: "practice", match: "qm" + n });
  await openReports(page, here.url);
  await page.getByLabel("Event").selectOption({ label: "Practice" });
  let sent = 0;
  await page.route("**/api/admin/fixes/*", route => (++sent > 1 ? route.abort() : route.continue()));
  await button(page, "Move to Demo event").click();
  await sayYes(page, "Move 2 reports");
  await shows(page, ".confirm .outcome", "The server does not answer. Check the signal and try again.");
  await shows(page, "[aria-label='In the wrong event'] > p", "1 of these reports was saved after Demo event had begun, but in Practice.");
  await saveSetting(here.db, "event", "practice");
  await page.unroute("**/api/admin/fixes/*");
  await page.reload();
  await says(page, "1 report");
  await page.getByLabel("Event").selectOption({ label: "Demo event" });
  await says(page, "37 reports");
  assert.equal(await page.locator("[aria-label='In the wrong event']").count(), 0);
  await page.context().close();
});
