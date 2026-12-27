// The event: which one is active, loading one, and typing one by hand. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { doubleTap } from "../help/hands.ts";
import { button, sayYes, setup, statusOf } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const part = (page: Page) => page.locator("#event");
const text = (page: Page, label: string) => page.getByRole("textbox", { name: label, exact: true });

/** An event over there with three teams and two matches. */
const regional = () => ({
  name: "Test Regional", day: "2027-03-12",
  teams: [{ number: "9971", name: "Gear Grinders" }, { number: "9972", name: "Iron Moose" }, { number: "9980B", name: "Bolt" }],
  matches: [
    { key: "qm1", time: Date.UTC(2027, 2, 12, 15) / 1000, red: ["9971", "9972", "9980B"], blue: ["1", "2", "3"] },
    { key: "qm2", time: null, red: ["1", "2", "3"], blue: ["9971", "9972", "9980B"] },
  ],
});

test("another event becomes the active one only after a question, and the reports of the old one stay", async () => {
  const page = await here.admin();
  await doubleTap(button(page, "Use this event Practice"), "Switch to Practice");
  await part(page).getByText("Make Practice the active event? Every phone switches to it.").waitFor();
  await page.waitForTimeout(300);
  assert.equal((await statusOf(page)).event!.key, "2027demo", "a double tap is no answer");
  await sayYes(page, "Switch to Practice");
  await part(page).getByText("Practice is active now.").waitFor();
  assert.equal((await statusOf(page)).event!.key, "practice");
  await page.getByText("Practice is active, and it is only for practice.").waitFor();
  assert.match(await page.evaluate(() => document.activeElement!.textContent!.trim()), /^Practice/, "the keyboard stands at the event");
  assert.equal((await here.db.query("select count(*) as n from app.reports"))[0]!.n, 36);
  await page.context().close();
});

test("Escape and the other button leave everything as it is, and the keyboard is back at the button", async () => {
  const page = await here.admin();
  for (const leave of [() => page.keyboard.press("Escape"), () => button(page, "Keep Demo event").click()]) {
    await button(page, "Use this event Practice").click();
    await part(page).getByRole("group", { name: /^Make Practice the active event/ }).waitFor();
    await leave();
    assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("aria-label")), "Use this event Practice");
  }
  assert.equal((await statusOf(page)).event!.key, "2027demo");
  await page.context().close();
});

test("an event is loaded by its key and refreshed, and the server says in its own words what does not work", async () => {
  here.blueAlliance.events["2027test"] = regional();
  const page = await here.admin(), key = text(page, "Load an event from The Blue Alliance");
  await button(page, "Load").click();
  await page.getByText("Type the key of the event first, for example 2027ilch.").waitFor();

  await key.fill("2027nope");
  await key.press("Enter");
  await sayYes(page, "Load 2027nope");
  await page.getByText("The Blue Alliance does not know this event. Check the key, for example 2027ilch.").waitFor();
  await button(page, "Not now").click();
  assert.equal(await key.inputValue(), "2027nope", "what was typed is still there");

  await key.fill(" 2027TEST ");
  await key.press("Enter");
  await sayYes(page, "Load 2027test");
  await page.getByText("Test Regional is active now, with 3 teams and 2 matches.").waitFor();
  await part(page).getByRole("heading", { name: "Test Regional" }).waitFor();

  here.blueAlliance.events["2027test"]!.teams.push({ number: "9974", name: "Prairie Bots" });
  await button(page, "Refresh now").click();
  await page.getByText("Up to date, with 4 teams and 2 matches.").waitFor();
  here.blueAlliance.isDown = true;
  await button(page, "Refresh now").click();
  await page.getByText("The Blue Alliance does not answer. Try again in a minute, or type teams and matches by hand.").waitFor();
  assert.equal((await statusOf(page)).event!.teams.length, 4);
  await page.context().close();
});

test("the whole address of an event does as well as its key, and nobody is asked about something that cannot be a key", async () => {
  const page = await here.admin(), key = text(page, "Load an event from The Blue Alliance");
  for (const typed of ["https://www.thebluealliance.com/events/2027", "lakeside", "2027 ilch"]) {
    await key.fill(typed);
    await button(page, "Load").click();
    await page.getByText("Type the key of the event first, for example 2027ilch.").waitFor();
    assert.equal(await key.inputValue(), typed, "it can be corrected");
  }
  for (const typed of ["https://www.thebluealliance.com/event/2027ilch#rankings", "thebluealliance.com/match/2027ilch_qm4", " 2027ILCH/ "]) {
    await key.fill(typed);
    await key.press("Enter");
    await page.getByText("Load 2027ilch and make it the active event? Every phone switches to it.").waitFor();
    await button(page, "Not now").click();
  }
  await page.context().close();
});

test("a new event is typed by hand, its lines are checked while somebody types, and it does not become active by itself", async () => {
  const page = await here.admin();
  await button(page, "Type a new event by hand").click();
  await button(page, "Save").click();
  await page.getByText("Give the event a name.").waitFor();
  await text(page, "Name").fill("Winter Scrimmage");
  await page.getByLabel("First day").fill("2027-02-20");
  await page.getByLabel("Last day").fill("2027-02-21");
  assert.equal(await text(page, "Key").getAttribute("placeholder"), "2027winterscrimmage");

  await text(page, "Teams").fill("Team Name\n1 One\n2 Two\n3 Three\n4 Four\n5 Five\n6 Six\n6 Six again\n");
  await text(page, "Schedule").fill("Q1 9:30 1 2 3 4 5 6\nQ2 9:40 1 2 3 4 5\nQ3 Sun 9:00 6 5 4 3 2 1\n");
  await page.getByText("6 teams", { exact: true }).waitFor();
  await page.getByText("2 matches, from Q1 on Sat, Feb 20 at 9:30 AM to Q3 on Sun, Feb 21 at 9:00 AM. Times are Central Standard Time.").waitFor();
  await page.getByText("In Q1, red is 1 2 3 and blue is 4 5 6.").waitFor();
  await button(page, "Line 8, “6 Six again”, has a team that is there already: 6.").waitFor();
  await button(page, "Save").click();
  await page.getByText("2 lines cannot be read. Correct or delete what is marked, then save again.").waitFor();

  await button(page, "Line 2, “Q2 9:40 1 2 3 4 5”, has 5 teams and needs 6.").click();
  await page.keyboard.type("Q2 9:40 1 2 3 4 5 6"); // the line is marked, so typing takes its place
  await text(page, "Teams").fill("1 One\n2 Two\n3 Three\n4 Four\n5 Five\n6 Six");
  await button(page, "Blue, First in each line").click();
  await page.getByText("In Q1, red is 4 5 6 and blue is 1 2 3.").waitFor();
  await button(page, "Save").click();
  await page.getByText("Winter Scrimmage is saved. Tap Use this event when the phones should switch to it.").waitFor();
  assert.equal((await statusOf(page)).event!.key, "2027demo");

  await button(page, "Use this event Winter Scrimmage").click();
  await sayYes(page, "Switch to Winter Scrimmage");
  await page.getByText("Winter Scrimmage is active now.").waitFor();
  const { key, starts, ends, teams, matches } = (await statusOf(page)).event!;
  assert.deepEqual([key, starts, ends, teams.length], ["2027winterscrimmage", "2027-02-20", "2027-02-21", 6]);
  const time = (day: number, hour: number, minute: number) => Date.UTC(2027, 1, day, hour + 6, minute) / 1000; // Chicago in winter
  assert.deepEqual(matches.map(({ key, time, red, blue }) => [key, time, red.join(), blue.join()]), [
    ["qm1", time(20, 9, 30), "4,5,6", "1,2,3"], ["qm2", time(20, 9, 40), "4,5,6", "1,2,3"], ["qm3", time(21, 9, 0), "3,2,1", "6,5,4"],
  ]);
  await page.context().close();
});

test("while an event is being saved nobody can type what would be gone with the form, and all of it is still there when that fails", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>(), areLocked = () => page.locator(".fields, .lists").evaluateAll(all => all.map(one => (one as HTMLElement).inert));
  await button(page, "Type a new event by hand").click();
  await text(page, "Name").fill("Winter Scrimmage");
  await page.getByLabel("First day").fill("2027-02-20");
  await page.getByLabel("Last day").fill("2027-02-21");
  await page.route("**/api/admin/event", async route => { await slow.promise; await route.abort(); }, { times: 1 });
  await button(page, "Save").click();
  await button(page, "One moment").waitFor();
  assert.deepEqual(await areLocked(), [true, true]);
  slow.resolve();
  await page.getByText("The server does not answer. Check the signal and try again.").waitFor();
  assert.deepEqual([await areLocked(), await text(page, "Name").inputValue()], [[false, false], "Winter Scrimmage"]);
  await button(page, "Save").click();
  await page.getByText("Winter Scrimmage is saved.").waitFor();
  await page.context().close();
});

test("the active event is changed by hand, and whoever takes something out is asked first", async () => {
  here.blueAlliance.events["2027test"] = regional();
  const page = await here.admin();
  await text(page, "Load an event from The Blue Alliance").fill("2027test");
  await button(page, "Load").click();
  await sayYes(page, "Load 2027test");
  await page.getByText("Test Regional is active now").waitFor();
  await button(page, "Change by hand").click();
  assert.equal(await text(page, "Schedule").inputValue(), "Q1 9:00 AM 9971 9972 9980B vs 1 2 3\nQ2 1 2 3 vs 9971 9972 9980B");
  assert.equal(await text(page, "Key").count(), 0, "the key of an event never changes");
  await button(page, "Close").waitFor(); // nothing is changed, so nothing can get lost

  await text(page, "Teams").fill("9971 Gear Grinders Two\n9980B Bolt\n9999 Late Entry");
  await button(page, "Save").click();
  await page.getByText("This takes out 1 team that phones have now. Reports about them are kept.").waitFor();
  await sayYes(page, "Keep typing");
  assert.match(await text(page, "Teams").inputValue(), /Late Entry/);
  await button(page, "Save").click();
  await sayYes(page, "Save it");
  await page.getByText("Saved. Test Regional has 4 teams and 2 matches. 9972 cannot be taken out, because The Blue Alliance lists them.").waitFor();
  assert.deepEqual((await statusOf(page)).event!.teams.map(team => team.name), ["Gear Grinders Two", "Iron Moose", "Bolt", "Late Entry"]);
  await page.context().close();
});

test("the practice event does not turn into the real one with what was tried in it: what was typed becomes a new event", async () => {
  await here.db.query("update app.settings set value = '\"practice\"' where key = 'event'");
  await here.db.query("update app.reports set event = 'practice' where match = 'qm1'"); // somebody has tried the form
  const page = await here.admin();
  await button(page, "Change by hand").click();
  await text(page, "Name").fill("Test Regional");
  await page.getByLabel("Last day").fill("2027-02-20");
  await page.getByLabel("First day").fill("2027-02-20");
  await text(page, "Teams").fill("1 One\n2 Two\n3 Three\n4 Four\n5 Five\n6 Six");
  await text(page, "Schedule").fill("Q1 9:30 1 2 3 4 5 6");
  await button(page, "No, Only for practice").click();
  await page.getByText("Whatever was tried in it would count then.").waitFor();
  await button(page, "Save").click();
  await sayYes(page, "Save it");
  await page.getByText("There are reports in this event that were only practice, and they would count. Save it as a new event instead.").waitFor();
  await button(page, "Keep typing").click();
  await button(page, "Make it a new event").click();
  await page.getByRole("heading", { name: "A new event" }).waitFor();
  await button(page, "Save").click();
  await page.getByText("Test Regional is saved. Tap Use this event when the phones should switch to it.").waitFor();
  const { events, event } = await statusOf(page);
  assert.deepEqual(events.filter(one => one.name === "Test Regional").map(one => [one.key, one.practice]), [["2027testregional", false]]);
  assert.deepEqual([event!.key, event!.practice, event!.teams.length], ["practice", true, 18]);
  await page.context().close();
});

test("what somebody types survives a reload, and is thrown away only after a question", async () => {
  const page = await here.admin();
  await button(page, "Type a new event by hand").click();
  await text(page, "Teams").fill("9971 Gear Grinders\n9972 Iron Moose");
  await page.reload();
  await page.getByRole("heading", { name: "A new event" }).waitFor();
  assert.equal(await text(page, "Teams").inputValue(), "9971 Gear Grinders\n9972 Iron Moose");
  await button(page, "Throw away").click();
  await sayYes(page, "Throw it away");
  await page.getByRole("heading", { name: "A new event" }).waitFor({ state: "detached" });
  await page.reload();
  await part(page).getByRole("heading", { name: "Demo event" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "A new event" }).count(), 0);
  await page.context().close();
});

test("a key that is taken is not overwritten", async () => {
  const page = await here.admin();
  await button(page, "Type a new event by hand").click();
  await text(page, "Name").fill("Mine");
  await text(page, "Key").fill("2027DEMO");
  await button(page, "Save").click();
  await page.getByText("There is already an event with the key 2027demo. Make that one active and change it, or use another key.").waitFor();
  assert.equal((await statusOf(page)).event!.teams.length, 18);
  await page.context().close();
});

test("without a key for The Blue Alliance the screen says so and offers typing instead", async () => {
  const page = await here.admin();
  await page.route("**/api/admin/status", async route => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), tba: false } });
  });
  await page.reload();
  await page.getByText("This server has no key for The Blue Alliance, so it cannot load events.").waitFor();
  assert.equal(await button(page, "Load").count() + (await button(page, "Refresh now").count()), 0);
  await button(page, "Type a new event by hand").waitFor();
  await page.context().close();
});

test("many events stand in a short list until somebody wants to see all", async () => {
  for (let n = 1; n <= 8; n++) {
    const day = "2026-03-0" + n, typed = JSON.stringify({ name: "Event " + n, starts: day, ends: day, teams: [], matches: [] });
    await here.db.query("insert into app.events (key, typed) values ($1, $2)", ["2026e" + n, typed]);
  }
  const page = await here.admin(), uses = page.getByRole("button", { name: /^Use this event/ });
  assert.equal(await uses.count(), 5);
  await button(page, "Show all 9").click();
  assert.equal(await uses.count(), 9);
  await page.context().close();
});
