// The first screen, called Scout: the next match and the ways around it, which robot a phone watches, the event, and a card for every other form.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { dateOf, dayOf } from "../../src/app/common/times.ts";
import { designFile } from "../../src/server/db/designs.ts";
import { publish } from "../../src/server/db/publish.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { doubleTap } from "../help/hands.ts";
import { publishNow, putAway, smallForm, withEvent } from "../help/screens/event.ts";
import {
  begin, bumper, chipSays, countAndSave, isThere, join, lookAtServer, named, next, open, press, reportsBy, scoutNext, settled, shows, tap,
  TELEOP, title, undo, watch,
} from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { untilStored } from "../help/screens/storage.ts";

const here = stage();
beforeEach(() => here.fresh()); // the event of the demo goes on by the clock, and on a busy computer this file takes many minutes
after(() => assert.deepEqual(here.problems, []));

/* ---------- the next match ---------- */

test("a phone that joins during the event offers a short list, and the match after the one it saves", async () => {
  const { page, name, end } = await begin(here);
  await next(page, /You watch Red 2 .*Which match is next\? Q\d+ .*Q\d+ .*Q\d+ .*Q\d+ /);
  assert.equal(await isThere(page, "Start scouting"), false, "nobody guesses");
  await press(page, /^Q9 9978 Static Shock/);
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  await countAndSave(page, 3);
  await next(page, /Next up.* 9979 Lake Effect Q10 Red 2 Start scouting Skip Q10 Different match or robot/);
  await shows(page, "[aria-label='After that']", /After that Q11 Red 2 9973 Voltage Vikings Q12 Red 2 9985 Granite Gears/);
  await shows(page, ".said", "Saved on this phone.");
  await press(page, "Start scouting");
  await bumper(page, /Q10/);
  assert.equal(await page.locator(".said").innerText(), "", "what was said about the last report does not follow into the next one");
  await countAndSave(page, 1);
  await next(page, /Q11 Red 2 Start scouting/);
  await chipSays(page, "All sent");
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.match, r.team, r.seat]), [["qm9", "9978", "red2"], ["qm10", "9979", "red2"]]);
  await end();
});

test("Skip goes on by one match, also with a double tap, and there is a way back", async () => {
  const { page, end } = await begin(here, { rests: "real rests" });
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await press(page, "Skip Q10"); // from here on the button stays in its place
  await next(page, /Q11 Red 2/);
  await settled(page);
  await doubleTap(named(page, "Skip Q11"));
  await settled(page);
  await next(page, /Q12 Red 2 Start scouting Q11 is skipped\. Go back to it/);
  await press(page, "Go back to it");
  await next(page, /Q11 Red 2 Start scouting Skip Q11/);
  await end();
});

test("an unfinished report about the next match is continued, and one about another match stays on the screen until it is done", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await press(page, "Start scouting");
  await page.getByRole("button", { name: "Auto cycles, add one" }).click();
  await press(page, "Back");
  await press(page, "Continue Q10");
  await shows(page, ".big-key", /Auto cycles .* 1$/);
  await press(page, "Back");
  await press(page, "Skip Q10");
  await shows(page, "[aria-label='Not finished']", /Not finished Q10 Red 2 9979 Lake Effect Not finished/);
  await press(page, /^Q10 Red 2/);
  await countAndSave(page, 2);
  assert.equal(await page.locator("[aria-label='Not finished']").count(), 0);
  await next(page, /Q11 Red 2/); // a match that was filled in later does not take the scout back
  await chipSays(page, "All sent");
  assert.equal((await reportsBy(here, name)).length, 2);
  await end();
});

test("a form that was only looked at leaves nothing behind", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await press(page, "Next: Finish");
  await press(page, "Back");
  assert.equal(await page.locator("[aria-label='Not finished']").count(), 0);
  await press(page, /^Q9 /);
  await bumper(page, /Q9/);
  await page.goBack();
  await press(page, /^My reports/);
  await shows(page, ".screen-body", /^Nothing here yet/);
  await end();
});

test("after the last match the screen says so, and playoffs without teams ask for the number", async () => {
  const teams = [{ number: "9971", name: "Gear Grinders" }], match = (key: string, red: string[]) => ({ key, time: null, red, blue: [] });
  await withEvent(here, { teams, matches: [match("qm1", ["9971"]), match("sf1m1", [])] }, async () => {
    const { page, name, end } = await begin(here, { seat: "Red 1" });
    await scoutNext(page, 1);
    await next(page, /Match No team yet SF1 Red 1 Start scouting/);
    await press(page, "Start scouting");
    await press(page, "Start");
    await page.getByRole("alert").getByText("Type the team number.").waitFor();
    await page.fill("[name=team]", "9980 b");
    await press(page, "Start SF1, Red 1, 9980B");
    await countAndSave(page, 2);
    await next(page, /That was the last match on the schedule\. Different match or robot/);
    await chipSays(page, "All sent");
    assert.deepEqual((await reportsBy(here, name)).map(r => [r.match, r.team]), [["qm1", "9971"], ["sf1m1", "9980B"]]);
    await end();
  });
});

/** The phone believes that so many minutes have gone by, and somebody looks at it again. */
async function later(page: Page, minutes: number): Promise<void> {
  await page.clock.setFixedTime(Date.now() + minutes * 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

test("after a break nobody is led into a match that is long over: the phone offers a few, and says the day when it is not today", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await later(page, 20);
  await next(page, /Q10 Red 2 Start scouting/); // the event runs late, and this scout is at work
  await later(page, 70);
  await next(page, /Which match is next\? Q10 9979 .* Q16 .* Q17 .* Q18 .* Q19 .* Different match or robot$/);
  assert.equal(await isThere(page, "Start scouting"), false);
  await later(page, 24 * 60);
  await next(page, /Q10 9979 Lake Effect \w{3} \d+:\d\d [AP]M/);
  await press(page, /^Q10 /);
  await bumper(page, /9979 Lake Effect Q10 Red 2/);
  await end();
});

test("a screen that stays on all day looks at the clock by itself", async () => {
  const page = await here.phone();
  await page.clock.install();
  await join(page, here.url, "Tablet");
  await watch(page, "Red 2");
  await next(page, /Which match is next\? Q7 .* Q8 .* Q9 .* Q10 /);
  await page.clock.fastForward(70 * 60_000);
  await next(page, /Which match is next\? Q16 .* Q17 .* Q18 .* Q19 /);
  await page.context().close();
});

/* ---------- different match or robot ---------- */

test("a scout picks another match and one of its six robots", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm12");
  await press(page, /^Blue 1/);
  await press(page, "Start Q12, Blue 1, 9977");
  await bumper(page, /9977 Copper Foxes Q12 Blue 1/);
  assert.equal(await page.locator(".bumper.blue").count(), 1);
  await end();
});

test("as long as nobody can know the match, none is filled in", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await shows(page, "dialog", /Red 1 Red 2 Red 3 Blue 1 Blue 2 Blue 3/);
  await page.fill("[name=team]", "9971");
  await press(page, /^Start/);
  await page.getByRole("alert").getByText("Pick a match.").waitFor();
  await end();
});

test("a team number that is typed wins, and the number from the schedule stands beside it", async () => {
  const { page, name, end } = await begin(here);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm9");
  await page.fill("[name=team]", " 9980b");
  await shows(page, "dialog", /Schedule says 9978/);
  await press(page, "Start Q9, Red 2, 9980B");
  await bumper(page, /9980B Schedule says 9978 Q9 Red 2/);
  await countAndSave(page, 1);
  await chipSays(page, "All sent");
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.team, r.seat]), [["9980B", "red2"]]);
  await end();
});

test("while a number is typed letter by letter, it may be another robot for a moment, and the seat comes back", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm9");
  const team = page.locator("[name=team]");
  await team.pressSequentially("9980"); // plays as Blue 3 in this match
  await named(page.locator("dialog"), "Start Q9, Blue 3, 9980").waitFor();
  await team.pressSequentially("B");
  await press(page, "Start Q9, Red 2, 9980B");
  await bumper(page, /9980B Schedule says 9978 Q9 Red 2/);
  await press(page, "Change match or robot");
  await press(page, /^Blue 1/);
  await team.pressSequentially("9973");
  await named(page.locator("dialog"), "Change to Q9, Red 1, 9973").waitFor();
  await team.press("Backspace");
  await press(page, "Change to Q9, Blue 1, 997");
  await end();
});

test("a number that was typed into a report stays when its match is picked from the short list again", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 9978/);
  await press(page, "Change match or robot");
  await page.fill("[name=team]", "5588");
  await press(page, "Change to Q9, Red 2, 5588");
  await tap(page, TELEOP, 3);
  await press(page, "Back");
  await press(page, /^Q9 5588/);
  await bumper(page, /5588 Schedule says 9978 Q9 Red 2/);
  await undo(page, "Teleop cycles 3");
  await end();
});

test("a typed number also counts for a report about this robot that was started before", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await tap(page, TELEOP, 2);
  await press(page, "Back");
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm9");
  await page.fill("[name=team]", "9980B");
  await press(page, "Start Q9, Red 2, 9980B");
  await bumper(page, /9980B Schedule says 9978 Q9 Red 2/);
  await undo(page, "Teleop cycles 2");
  await page.reload();
  await bumper(page, /9980B/);
  await end();
});

test("a number that plays in this match says which robot it is", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm9");
  await page.fill("[name=team]", "9975");
  await press(page, "Start Q9, Blue 2, 9975");
  await bumper(page, /9975 Torque Theory Q9 Blue 2/);
  await end();
});

test("a match that is not on the schedule is typed, and what cannot be read is said", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await press(page, "Type another match");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("name")), "match");
  await page.fill("[name=match]", "the big one");
  await page.fill("[name=team]", "9971");
  await press(page, /^Start/);
  await page.getByRole("alert").getByText("Type the match, for example Q14, SF3 or F2.").waitFor();
  await page.fill("[name=match]", "f 2");
  await press(page, "Start F2, Red 2, 9971");
  await bumper(page, /9971 Gear Grinders F2 Red 2/);
  await end();
});

test("a robot that was reported before opens again, because a second report would count twice", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 2);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm9");
  await press(page, "Start Q9, Red 2, 9978");
  await shows(page, ".said", "You have saved this report before. You can correct it here. When the match is played again, take it back and start a new one.");
  await named(page, "Correct this report").waitFor();
  await press(page, "Back");
  await chipSays(page, "All sent");
  assert.equal((await reportsBy(here, name)).length, 1);
  await end();
});

const second = "Another phone has sent a report about this robot in this match. This will be a second one.";

test("whoever scouts a robot that another phone has reported already is told that this will be a second report", async () => {
  const { page, end } = await begin(here);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm5"); // the demo event has reports about its first eight matches
  await press(page, /^Start Q5, Red 2/);
  await shows(page, ".said", second);
  await bumper(page, /Q5 Red 2/);
  await tap(page, TELEOP, 1);
  await press(page, "Change match or robot");
  await page.selectOption("[name=match]", "qm25");
  await press(page, /^Change to Q25, Red 2/);
  assert.equal(await page.locator(".said").innerText(), "", "nobody has reported this one");
  await press(page, "Change match or robot");
  await page.selectOption("[name=match]", "qm6");
  await press(page, /^Change to Q6, Red 2/);
  await shows(page, ".said", second);
  await end();
});

test("what is said on a form stays until the next page, or the buttons above it would move under a finger that counts", async () => {
  const { page, end } = await begin(here), place = () => page.getByRole("button", { name: TELEOP, exact: true }).boundingBox();
  await page.evaluate(() => { // the six seconds of good news are over at once
    const real = window.setTimeout.bind(window);
    window.setTimeout = ((work: () => void, ms?: number, ...more: unknown[]) => real(work, ms === 6000 ? 30 : ms, ...more)) as typeof setTimeout;
  });
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", "qm5");
  await press(page, /^Start Q5, Red 2/);
  await shows(page, ".said", second);
  const before = await place();
  await page.waitForTimeout(300);
  await shows(page, ".said", second);
  assert.deepEqual(await place(), before);
  await press(page, "Next: Finish");
  assert.equal(await page.locator(".said").innerText(), "");
  await end();
});

/* ---------- which robot ---------- */

test("the plan of the admin says which robot a scout watches, until the scout picks another one, and a newer plan counts again", async () => {
  const seats = { red1: "Jonah", red2: "Avery", red3: "Priya", blue1: "Mia", blue2: "Theo", blue3: "Sam" };
  const { page, end } = await begin(here, { name: "theo", seat: null }), watches = (seat: string) => next(page, new RegExp("^You watch " + seat));
  await watches("Blue 2"); // the plan says Theo
  await press(page, "Change the robot you watch");
  await shows(page, "dialog", /Red 1 Jonah Red 2 Avery Red 3 Priya Blue 1 Mia Blue 2 Theo Blue 3 Sam/);
  await watch(page, "Red 3");
  await watches("Red 3");
  await untilStored(page, ({ seat }) => seat === "red3");
  await page.reload();
  await watches("Red 3");
  try {
    await saveSetting(here.db, "seats", { ...seats, red1: "Theo", blue2: "Jonah" });
    await lookAtServer(page);
    await watches("Red 1");
    await press(page, "Change the robot you watch");
    await watch(page, "Blue 1");
    await next(page, /^You watch Blue 1 Change the robot you watch The plan has Mia for this robot\. Which match is next\?/);
    // Somebody else has taken over. Without this both would watch the same robot, and nobody the other one.
    await saveSetting(here.db, "seats", { ...seats, blue2: "Jonah", red1: "Noor" });
    await lookAtServer(page);
    await next(page, /^Which robot do you watch\? Red 1 Noor/);
  } finally {
    await saveSetting(here.db, "seats", seats);
  }
  await end();
});

test("somebody who is not on the plan is asked first", async () => {
  const { page, end } = await begin(here, { name: "Nobody", seat: null });
  await next(page, /^Which robot do you watch\? Red 1 Jonah/);
  assert.equal(await isThere(page, "Start scouting"), false);
  await watch(page, "Blue 3");
  await next(page, /You watch Blue 3/);
  await end();
});

test("whoever taps the robot of somebody else is asked who it is, and Yes gives the phone that name", async () => {
  const { page, name, end } = await begin(here, { seat: null });
  await press(page, /^Blue 1 Mia/);
  await shows(page, "dialog", "Are you Mia? The plan says that Mia watches Blue 1. Yes, I am Mia No, I am " + name);
  await press(page, "No, I am " + name);
  await next(page, /^You watch Blue 1/);
  await title(page, "Hi, " + name);
  await press(page, "Change the robot you watch");
  await press(page, /^Red 1 Jonah/);
  await press(page, "Yes, I am Jonah");
  await title(page, "Hi, Jonah");
  await next(page, /^You watch Red 1/);
  await press(page, /^Q9 /);
  await countAndSave(page, 2);
  await chipSays(page, "All sent");
  assert.deepEqual((await reportsBy(here, "Jonah")).map(r => [r.match, r.seat]), [["qm9", "red1"]]);
  await end();
});

/* ---------- the event ---------- */

test("a phone whose event is over says so, because reports for the next event would go to the old one", async () => {
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  await withEvent(here, { name: "Week 1 event", starts: day(14), ends: day(13) }, async () => {
    const { page, end } = await begin(here);
    await shows(page, ".event", "Week 1 event is over. Ask an admin to choose the next event.");
    await page.context().setOffline(true);
    await shows(page, ".event", "Week 1 event is over. Open the app where there is signal, so that it gets the next event.");
    await press(page, /^My reports/);
    await page.getByText("They are those of an event that is over.").waitFor();
    await end();
  });
});

test("the screen says so when the event is only for practice, when there is none, and when there is no schedule", async () => {
  await withEvent(here, { practice: true }, async () => {
    const { page, end } = await begin(here);
    await shows(page, ".screen-body", /^Practice event\. Nothing you save here counts\./);
    await end();
  });
  await withEvent(here, null, async () => {
    const { page, end } = await begin(here, { seat: null });
    await shows(page, ".screen-body", "No event is active yet. Ask an admin to choose one.");
    await press(page, "Pits");
    await shows(page, ".screen-body", "No event is active yet. Ask an admin to choose one.");
    await end();
  });
  await withEvent(here, { matches: [], practice: false }, async () => {
    const { page, name, end } = await begin(here);
    await next(page, /There is no schedule yet\. Until then, type the match and the team\. Different match or robot/);
    await press(page, "Different match or robot");
    await page.fill("[name=match]", "14");
    await page.fill("[name=team]", "9974");
    await press(page, "Start Q14, Red 2, 9974");
    await countAndSave(page, 1);
    await chipSays(page, "All sent");
    assert.deepEqual((await reportsBy(here, name)).map(r => [r.event, r.match, r.team, r.seat]), [["2027other", "qm14", "9974", "red2"]]);
    await end();
  });
});

test("before an event has begun, the screen says when it does and that everything counts already, also without a schedule", async () => {
  const day = dayOf(new Date(Date.now() + 3 * 86_400_000)), first = dateOf(day, 9 * 60), count = "What you save now counts already.";
  const minutesTo = (hour: number) => (dateOf(day, hour * 60).getTime() - Date.now()) / 60_000;
  const words = first.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const schedule = [{ key: "qm1", time: first.getTime() / 1000, red: ["9971"], blue: [] }];
  for (const matches of [schedule, []]) await withEvent(here, { name: "Week 3 event", starts: day, ends: day, matches }, async () => {
    const { page, end } = await begin(here), hasBegun = "Week 3 event", hasNot = hasBegun + " begins on " + words + ". " + count;
    await shows(page, ".event", hasNot);
    await later(page, minutesTo(-1));
    await shows(page, ".event", hasNot);
    await later(page, minutesTo(6)); // two hours before the first match, when there is one
    await shows(page, ".event", matches.length ? hasNot : hasBegun);
    await later(page, minutesTo(8));
    await shows(page, ".event", hasBegun);
    await end();
  });
});

test("while its matches are being played an event has begun, whatever its first day says", async () => {
  const tomorrow = dayOf(new Date(Date.now() + 86_400_000));
  await withEvent(here, { name: "Evening event", starts: tomorrow, ends: tomorrow }, async () => {
    const { page, end } = await begin(here);
    await next(page, /Which match is next\?/);
    await shows(page, ".event", "Evening event");
    await end();
  });
});

test("a tablet that has missed the schedule says what to do, as long as it has no signal", async () => {
  await withEvent(here, { matches: [] }, async () => {
    const { page, end } = await begin(here), missing = "This device has no schedule yet. Take it to a signal once.";
    await page.context().setOffline(true);
    await next(page, new RegExp(missing + " Until then, type the match and the team\\. Different match or robot"));
    await press(page, /^My reports/);
    const point = page.locator("li", { hasText: "Schedule and teams stored" });
    await point.getByText(missing, { exact: true }).waitFor();
    await page.context().setOffline(false);
    await point.getByText("There is no schedule yet. It comes by itself, often only on the first morning.", { exact: true }).waitFor();
    await end();
  });
});

/* ---------- other forms ---------- */

test("the ranking is offered for the last match and the next one, is about the whole match, and is not made twice", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 9978/);
  await countAndSave(page, 1);
  await shows(page, "[aria-label='Ranking']", /^Ranking One report for the whole match Q9 Q10 Another match$/);
  await press(page, "Q9");
  await bumper(page, /^Ranking Q9$/);
  await press(page, "1st, 9978");
  await press(page, "2nd, 9983");
  await press(page, "Save report");
  await named(page, "Q9, done").waitFor();
  await next(page, /Q10 Red 2/); // the ranking of Q9 does not move the scout on
  await press(page, "Q9, done");
  assert.ok(await isThere(page, "Correct this report"));
  await press(page, "Back");
  await title(page, "My reports");
  await press(page, "Scout");
  await press(page, "Another match");
  await page.selectOption("[name=match]", "qm20");
  await press(page, "Start Q20");
  await bumper(page, /^Ranking Q20$/);
  await press(page, "Back");
  await chipSays(page, "All sent");
  const ranking = (await reportsBy(here, name)).find(r => r.team === null)!;
  assert.deepEqual([ranking.match, ranking.seat, ranking.team], ["qm9", null, null]);
  await end();
});

test("every other live form gets a card: one more about a robot, one more about a team", async () => {
  await publishNow(here, "defense", () => smallForm("Defense", "robot"));
  await publishNow(here, "drivers", () => smallForm("Drivers", "team"));
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 9978/);
  await countAndSave(page, 1);
  await shows(page, "[aria-label='Defense']", /^Defense One report for one robot Q9 Q10 Another match$/);
  await page.locator("[aria-label='Defense']").getByRole("button", { name: "Q9" }).click();
  await settled(page);
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  await page.getByRole("textbox", { name: "Defense question" }).fill("Pushes well");
  await press(page, "Save report");
  await press(page, /^Drivers 0 of 18/);
  await press(page, "9975 Torque Theory, to do");
  await page.getByRole("textbox", { name: "Drivers question" }).fill("Three seniors");
  await press(page, "Save report");
  await title(page, "Pits");
  await chipSays(page, "All sent");
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.match, r.team]), [["qm9", "9978"], ["qm9", "9978"], [null, "9975"]]);
  await putAway(here, "defense");
  await putAway(here, "drivers");
  await end();
});

test("the pits have a card with how many are done, and the look comes from the server while the app is open", async () => {
  const { page, end } = await begin(here), ground = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await shows(page, "a.card", /^Pit scouting 0 of 18 done$/);
  assert.equal(await ground(), "rgb(239, 226, 205)");
  const dark = { app: "Dark scouting", ground: "#171717", panel: "#262626", ink: "#ffffff", soft: "#bdbdbd", logo: "" };
  await publishNow(here, "look", look => ({ ...look, ...dark }));
  await lookAtServer(page);
  await page.getByText("Dark scouting").waitFor();
  assert.equal(await ground(), "rgb(23, 23, 23)");
  await open(page, here.url);
  assert.equal(await ground(), "rgb(23, 23, 23)", "also right after the start");
  await end();
});

test("a form that needs a newer app is named, and the phone goes on with the last version it can draw", async () => {
  const { page, end } = await begin(here);
  // The server of this test knows the widget no better than the app, so the version is made strange behind its back.
  await publishNow(here, "ranking", doc => ({ ...doc, title: "Ranking two" }));
  await here.db.query("alter table app.design_versions disable trigger all");
  await here.db.query("update app.design_versions set needs = '[\"timer\"]' where doc ->> 'title' = 'Ranking two'");
  await lookAtServer(page);
  await page.getByText("The newest version of Ranking two does not work in it yet. The update loads by itself when there is signal.").waitFor();
  assert.ok(await page.getByRole("heading", { name: "Ranking", exact: true }).isVisible());
  await end();
});

/** Publishes the match form with one question more, as if that had been so many hours ago. */
async function addQuestion(label: string, note: string, hours = 0): Promise<void> {
  const live = await designFile(here.db, "match"), doc = structuredClone(live!.doc) as FormDoc;
  doc.pages[1]!.items.push({ id: "q_" + label.toLowerCase(), type: "text", label, width: "full", set: {} });
  const { id } = await publish(here.db, "match", { doc, base: live!.base, same: [], note }, "Sam");
  await here.db.query("alter table app.design_versions disable trigger all");
  await here.db.query("update app.design_versions set at = now() - make_interval(hours => $2) where id = $1", [id, hours]);
}
const NEWS = "[aria-label='Changed form']";

test("a form that was changed today says so on the first screen, with the words of the admin", async () => {
  const { page, end } = await begin(here), note = "Fouls is new, Driver rank is called Driver skill";
  assert.equal(await page.locator(NEWS).count(), 0, "a first version is no news");
  await addQuestion("Fouls", note);
  await lookAtServer(page);
  await shows(page, NEWS, "The Match form has changed " + note);
  await later(page, 24 * 60);
  await page.locator(NEWS).waitFor({ state: "detached" });
  await end();
});

test("a phone that gets the form days later, or whose clock is wrong, says so for a day from then on", async () => {
  const { page, end } = await begin(here), WRONG = 30 * 60; // minutes
  await later(page, WRONG);
  await addQuestion("Drops", "Drops is new", 50);
  await lookAtServer(page);
  await shows(page, NEWS, "The Match form has changed Drops is new");
  await later(page, WRONG + 23 * 60);
  await page.reload();
  await shows(page, NEWS, "The Match form has changed Drops is new");
  await later(page, WRONG + 25 * 60);
  await page.locator(NEWS).waitFor({ state: "detached" });
  await end();
});

test("the first report on the new form ends the news about it, and one that was only begun does not", async () => {
  const { page, end } = await begin(here);
  await addQuestion("Speed", "Speed is new");
  await lookAtServer(page);
  await shows(page, NEWS, "The Match form has changed Speed is new");
  await press(page, /^Q9 /);
  await tap(page, TELEOP, 1);
  await press(page, "Back");
  assert.equal(await page.locator(NEWS).count(), 1);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await title(page, /^Hi, /);
  assert.equal(await page.locator(NEWS).count(), 0);
  await end();
});
