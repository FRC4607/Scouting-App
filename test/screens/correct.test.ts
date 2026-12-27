// Around the open form: another robot, a saved report that is corrected, a new version of the form, and a second window.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { eventInfo, saveTyped } from "../../src/server/db/events.ts";
import { keepFix } from "../../src/server/db/reports.ts";
import { uuid } from "../../src/shared/text.ts";
import type { Answer, FixField } from "../../src/shared/types.ts";
import { publishNow, withEvent } from "../help/screens/event.ts";
import {
  AUTO, begin, bumper, countAndSave, lookAtServer, named, open, openForm, press, reportsBy, shows, tap, TELEOP, TELEOP_ID, title, undo,
} from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { untilStored } from "../help/screens/storage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

/* ---------- match and robot ---------- */

test("a wrong robot is changed in the open form, on the bumper or below the last page, and the counts stay", async () => {
  const { page, end, sent } = await openForm(here);
  await tap(page, TELEOP, 2);
  await press(page, "Change match or robot");
  await page.fill("[name=team]", "9980B");
  await press(page, "Change to Q9, Red 2, 9980B");
  await bumper(page, /9980B Schedule says 9978 Q9 Red 2/);
  await press(page, "Next: Finish");
  await press(page, "Wrong match or robot? Change it");
  assert.equal(await page.inputValue("[name=team]"), "9980B");
  await press(page, /^Blue 3/);
  await press(page, "Change to Q9, Blue 3, 9980");
  await bumper(page, /9980 Bolt Brigade Q9 Blue 3/);
  await press(page, "Save report");
  await shows(page, ".said", "Saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.team, report!.seat, report!.answers[TELEOP_ID]], ["9980", "blue3", 2]);
  await end();
});

test("when the schedule changes while a form is open, the report keeps its team and says what the schedule says now", async () => {
  const { page, end } = await openForm(here), event = (await eventInfo(here.db, "2027demo"))!;
  const matches = event.matches.map(m => (m.key === "qm9" ? { ...m, red: [m.red[0]!, "9971", m.red[2]!] } : m));
  await saveTyped(here.db, { ...event, matches });
  await lookAtServer(page);
  await bumper(page, /9978 Static Shock Schedule says 9971 Q9 Red 2|9978 Schedule says 9971 Static Shock Q9 Red 2/);
  await saveTyped(here.db, event);
  await end();
});

test("a pit form changes its team, and a ranking its match", async () => {
  const { page, end } = await openForm(here);
  await press(page, "Back");
  await press(page, "Pits");
  await press(page, "9972 Iron Moose, to do");
  await press(page, "Change team");
  await page.fill("[name=team]", "9973");
  await press(page, "Change to 9973");
  await bumper(page, /9973 Voltage Vikings Pit/);
  await press(page, "Java, Programming language");
  await press(page, "Back");
  await named(page, "9973 Voltage Vikings, started").waitFor();
  await named(page, "9972 Iron Moose, to do").waitFor();
  await press(page, "Scout");
  await page.locator("[aria-label='Ranking']").getByRole("button", { name: "Q9" }).click();
  await press(page, "Change match");
  await page.selectOption("[name=match]", "qm11");
  await press(page, "Change to Q11");
  await bumper(page, /^Ranking Q11$/);
  await named(page, "1st, 9973").waitFor();
  await end();
});

/* ---------- correcting ---------- */

test("a saved report is shown, corrected and sent again, and until Save the first one stays", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 3);
  await sent();
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await shows(page, ".rests", /Sent Saved by Scout/);
  assert.equal(await page.getByRole("button", { name: TELEOP }).isDisabled(), true, "nobody changes it by accident");
  await press(page, "Correct this report");
  await tap(page, TELEOP, 2);
  await press(page, "Back");
  await title(page, "My reports");
  await shows(page, "[aria-label='Not finished']", /Q9 Red 2 9978 Static Shock Change not saved Continue Throw away$/);
  assert.equal((await reportsBy(here, name))[0]!.answers[TELEOP_ID], 3);
  await press(page, "Continue");
  await undo(page, "Teleop cycles 5");
  await press(page, "Next: Finish");
  await press(page, "Save change");
  await title(page, "My reports");
  await shows(page, ".said", "Your change is saved on this phone.");
  const reports = await sent();
  assert.deepEqual(reports.map(r => [r.revision, r.answers[TELEOP_ID]]), [[2, 5]]);
  await end();
});

test("opening a saved report to correct it and going back without a change leaves nothing unfinished", async () => {
  const { page, end } = await openForm(here);
  await countAndSave(page, 3);
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await press(page, "Correct this report");
  await tap(page, AUTO);
  await press(page, /^Undo/);
  await press(page, "Back");
  await title(page, "My reports");
  await page.waitForTimeout(100);
  assert.equal(await page.locator("[aria-label='Not finished']").count(), 0);
  await end();
});

test("the name of the scout stands below the last page and can be put right, also in a saved report", async () => {
  const { page, name, end, sent } = await openForm(here);
  await tap(page, TELEOP, 1);
  await press(page, "Next: Finish");
  await shows(page, ".who", "Scout: " + name + " Change the scout");
  await press(page, "Save report");
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await press(page, "Correct this report");
  await press(page, "Next: Finish");
  await press(page, "Change the scout");
  await page.fill("[name=name]", "Eli");
  await press(page, "Change name");
  await shows(page, ".who", "Scout: Eli Change the scout");
  await press(page, "Save change");
  await sent();
  assert.equal((await reportsBy(here, name)).length, 0);
  assert.deepEqual((await reportsBy(here, "Eli")).map(r => [r.revision, r.match]), [[2, "qm9"]]);
  await press(page, "Scout");
  await title(page, "Hi, " + name); // only this report has another scout
  await end();
});

test("a scout takes back a report that should not count: it stays in the list, and its match is offered anew", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 9); // only trying
  await sent();
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await press(page, "Take it back");
  await shows(page, "dialog", /^Take this report back\? It stays on the server, but it does not count any more\..* Take it back Keep it$/);
  await press(page, "Keep it");
  await press(page, "Take it back");
  await press(page, "Take it back");
  await shows(page, ".said", "This report does not count any more.");
  await shows(page, "[aria-label='Sent']", /Q9 Red 2 9978 Static Shock Sent Does not count$/);
  await sent();
  const counted = async () =>
    (await here.db.query("select counted from app.reports where scout = $1 order by received_at", [name])).map(r => r.counted);
  assert.deepEqual(await counted(), [false]);

  await press(page, "Scout");
  await press(page, /^Q9 9978/); // as if nothing had been saved about it
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  await countAndSave(page, 2);
  await sent();
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.match, r.answers[TELEOP_ID]]), [["qm9", 9], ["qm9", 2]]);
  assert.deepEqual(await counted(), [false, true]);

  await press(page, /^My reports/);
  await press(page, /Does not count/);
  await shows(page, ".how-far", /Taken back\. It does not count until somebody corrects and saves it\.$/);
  assert.equal(await page.getByRole("button", { name: "Take it back" }).count(), 0);
  await press(page, "Correct this report");
  await press(page, "Back");
  await page.waitForTimeout(100);
  assert.equal(await page.locator("[aria-label='Not finished']").count(), 0, "only looked at");
  await press(page, /Does not count/);
  await press(page, "Correct this report");
  await press(page, "Next: Finish");
  await press(page, "Save change");
  await sent();
  assert.deepEqual((await counted()).sort(), [true, true]);
  await end();
});

/* ---------- what an admin has corrected ---------- */

const correctedBy = async (scout: string, field: FixField, value: Answer, was: Answer) => {
  const [report] = await reportsBy(here, scout);
  await keepFix(here.db, { id: uuid(), report: report!.id, field, value, was, reason: "", by: "Sam" });
};
const CORRECTED = ".how-far:not(:has(.state))";
/** Opens the report about Q9, and waits until the phone has the newest results. The clock of the server only gives seconds. */
async function openWithResults(page: Page): Promise<void> {
  await page.waitForTimeout(1100);
  await press(page, /^My reports/);
  const answer = page.waitForResponse(/api\/results/);
  await press(page, /^Q9 /);
  await (await answer).finished();
}
async function saysNothing(page: Page): Promise<void> {
  await page.waitForTimeout(500);
  assert.equal(await page.locator(CORRECTED).count(), 0);
}

test("a report that an admin has corrected says so to its scout, and what the results use", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 3);
  await sent();
  await openWithResults(page);
  await saysNothing(page);
  await correctedBy(name, `answers.${TELEOP_ID}`, 7, 3);
  await press(page, "Back");
  await openWithResults(page);
  await shows(page, CORRECTED, "An admin changed Teleop cycles from 3 to 7. The results use that.");
  await press(page, "Correct this report");
  await page.locator(CORRECTED).waitFor({ state: "detached" }); // not while somebody fills it in
  await tap(page, TELEOP, 2);
  await press(page, "Next: Finish");
  await press(page, "Save change");
  await sent();
  await correctedBy(name, "seat", "red3", "red2");
  await correctedBy(name, "team", "9983", "9978");
  await openWithResults(page);
  await shows(page, CORRECTED, "An admin changed the team from 9978 to 9983, changed the robot from Red 2 to Red 3 "
    + "and changed Teleop cycles from 5 to 7. The results use that.");
  await end();
});

test("as long as the results are older than what the scout has saved last, no admin is blamed for the difference", async () => {
  const { page, end, sent } = await openForm(here);
  await countAndSave(page, 3);
  await sent();
  await openWithResults(page);
  await saysNothing(page);
  await page.route("**/api/results?*", () => {}); // from now on the answer is on its way
  await press(page, "Correct this report");
  await tap(page, TELEOP, 2);
  await press(page, "Next: Finish");
  await press(page, "Save change");
  await sent();
  await press(page, /^Q9 /);
  await shows(page, ".how-far", /^Sent Saved by /);
  await saysNothing(page);
  await end();
});

test("an answer that does not fit is left out of the results, and that was no admin either", async () => {
  await publishNow(here, "match", doc => {
    doc.pages[1].items.push({ id: "q_weight", type: "number", label: "Weight", width: "full", set: { max: 150 } });
    return doc;
  });
  const { page, end, sent } = await openForm(here);
  await tap(page, TELEOP, 1);
  await press(page, "Next: Finish");
  await page.getByRole("textbox", { name: "Weight" }).fill("900");
  await press(page, "Save report");
  assert.equal((await sent())[0]!.answers.q_weight, 900);
  await openWithResults(page);
  await saysNothing(page);
  await end();
});

/* ---------- another event ---------- */

test("a report of another event takes no robots from the schedule of the active one", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 3);
  await page.locator("[aria-label='Ranking']").getByRole("button", { name: "Q9" }).click();
  await press(page, "1st, 9978");
  await press(page, "Save report");
  await sent();
  const other = ["9971", "9972", "9974", "9976", "9977", "9979"];
  await withEvent(here, { matches: [{ key: "qm9", time: null, red: other.slice(0, 3), blue: other.slice(3) }] }, async () => {
    await lookAtServer(page);
    await press(page, /^My reports/);
    await shows(page, "[aria-label='Sent']", /Event 2027demo.*Event 2027demo/);
    await press(page, /^Q9 Red 2/);
    await press(page, "Correct this report");
    await press(page, "Change match or robot");
    await press(page, "Red 3");
    await page.fill("[name=team]", "9983");
    await press(page, "Change to Q9, Red 3, 9983");
    await press(page, "Next: Finish");
    await press(page, "Save change");
    await press(page, /^Q9 Ranking/);
    await press(page, "Correct this report");
    assert.deepEqual(await page.locator(".plate").allInnerTexts(), ["9978"]);
    await press(page, "Back");
    await sent();
  });
  const saved = (await reportsBy(here, name)).map(r => [r.event, r.match, r.seat, r.team]);
  assert.deepEqual(saved.sort(), [["2027demo", "qm9", "red3", "9983"], ["2027demo", "qm9", null, null]].sort());
  await end();
});

test("a report that went to an event of the past is moved to the active one", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 3);
  await sent();
  await withEvent(here, { name: "Week 3 event" }, async () => {
    await lookAtServer(page);
    await press(page, /^My reports/);
    await press(page, /^Q9 Red 2/);
    await press(page, "Correct this report");
    await press(page, "Change match or robot");
    await page.locator("[name=event]").selectOption({ label: "Week 3 event" });
    assert.equal(await page.inputValue("[name=match]"), "qm9");
    await shows(page, "dialog", /Red 2 9978/);
    await press(page, "Change to Q9, Red 2, 9978");
    await press(page, "Next: Finish");
    await press(page, "Save change");
    await sent();
    assert.deepEqual((await reportsBy(here, name)).map(r => [r.event, r.revision, r.match, r.team]), [["2027other", 2, "qm9", "9978"]]);
    const [row] = await here.db.query("select event from app.reports where scout = $1", [name]);
    assert.equal(row!.event, "2027other");
    await press(page, "Scout");
    await shows(page, "[aria-label='Next match']", /Q10 Red 2/); // it counts for this event now
  });
  await end();
});

/* ---------- one that is there already ---------- */

test("a report that is changed to a robot this phone has saved already asks which one is meant", async () => {
  const { page, name, end, sent } = await openForm(here);
  await countAndSave(page, 1);
  await press(page, "Start scouting");
  await tap(page, TELEOP, 5);
  const moveToQ9 = async () => {
    await press(page, "Change match or robot");
    await page.selectOption("[name=match]", "qm9");
    await press(page, "Change to Q9, Red 2, 9978");
  };
  await moveToQ9();
  await shows(page, "dialog", /^You have a report about this already Q9, Red 2, 9978 is .* Open that one Keep both Leave this one as it is$/);
  await press(page, "Leave this one as it is");
  await bumper(page, /9979 Lake Effect Q10 Red 2/);
  await moveToQ9();
  await press(page, "Open that one");
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  await named(page, "Correct this report").waitFor();
  await press(page, "Back");
  await shows(page, "[aria-label='Not finished']", /Q10 Red 2/);
  await press(page, "Continue");
  await undo(page, "Teleop cycles 5");
  await moveToQ9();
  await press(page, "Keep both");
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await sent();
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.match, r.answers[TELEOP_ID]]), [["qm9", 1], ["qm9", 5]]);
  await end();
});

/* ---------- versions and windows ---------- */

test("a form that is published while a report is open changes nothing in it, and the next report has the new one", async () => {
  const { page, end, sent } = await openForm(here);
  await tap(page, TELEOP, 2);
  const version = await publishNow(here, "match", doc => {
    doc.pages[0].items.push({ id: "q_climbs", type: "counter", label: "Climbs", width: "full", set: {} });
    return doc;
  });
  await lookAtServer(page);
  await untilStored(page, ({ forms }) => forms.match === version.number);
  assert.equal(await page.locator(".big-key").count(), 3);
  await page.reload();
  await undo(page, "Teleop cycles 2");
  assert.equal(await page.locator(".big-key").count(), 3, "also after a refresh");
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await press(page, "Start scouting");
  await named(page, "Climbs, add one").waitFor();
  await tap(page, "Climbs, add one");
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await title(page, /^Hi, /);
  const [old, fresh] = await sent();
  assert.deepEqual([old!.version === version.id, "q_climbs" in old!.answers], [false, false]);
  assert.deepEqual([fresh!.version, fresh!.answers.q_climbs], [version.id, 1]);
  await end();
});

test("a form that was changed in another window says so, takes no tap for nothing, and opens again with the newest answers", async () => {
  const { page, end } = await openForm(here), other = await page.context().newPage();
  await tap(page, TELEOP, 1);
  await undo(page, "Teleop cycles 1");
  await other.goto(page.url());
  await undo(other, "Teleop cycles 1");
  await tap(other, TELEOP, 2);
  await undo(other, "Teleop cycles 3");
  await tap(page, AUTO);
  await shows(page, "dialog", "This form was changed in another window. Open it again to go on with the newest answers. Open it again");
  await press(page, "Open it again");
  await undo(page, "Teleop cycles 3");
  await tap(page, AUTO);
  await undo(page, "Auto cycles 1");
  await end();
});

test("a ranking from an event that is not the chosen one any more keeps its robots, also when a second tap takes a place away", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await press(page, "Q9");
  await press(page, "1st, 9978");
  await press(page, "Save report");
  await withEvent(here, { name: "Another event" }, async () => {
    await lookAtServer(page);
    await page.getByText("Another event").waitFor();
    await press(page, /^My reports/);
    await page.locator(".reports a", { hasText: "Ranking" }).click();
    await press(page, "Correct this report");
    await press(page, "1st, 9978");
    await press(page, "3rd, 9978");
    assert.equal(await named(page, "3rd, 9978").getAttribute("aria-pressed"), "true");
  });
  await end();
});

test("an address of a report that is not here says so and leads to the Scout screen", async () => {
  const { page, end } = await openForm(here);
  await open(page, here.url + "/fill/11111111-1111-4111-8111-111111111111");
  await title(page, "This report cannot be opened");
  await shows(page, ".screen-body", /This report is not on this phone any more\. Go to Scout$/);
  await press(page, "Go to Scout");
  await title(page, /^Hi, /);
  await end();
});
