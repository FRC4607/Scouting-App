// Scouts, phones and admins. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { SEATS } from "../../src/shared/schedule.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { doubleTap } from "../help/hands.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { join, lookAtServer, press } from "../help/screens/scout.ts";
import { button, sayYes, setup, statusOf } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

test("the team code stands there in large letters, and a new one is made only after a question", async () => {
  const page = await here.admin(), code = page.locator(".code");
  assert.equal(await code.textContent(), "DEMO-DEMO");
  assert.ok(parseFloat(await code.evaluate(element => getComputedStyle(element).fontSize)) >= 32);
  await page.getByText("Scouts open " + new URL(here.url).host + " on their phone").waitFor();
  await button(page, "Make a new code").click();
  await page.getByText("The old one stops working at once. Phones that have joined stay joined.").waitFor();
  assert.equal((await statusOf(page)).teamCode, "DEMO-DEMO");
  await sayYes(page, "Make a new code");
  await page.getByText("This is the new code.").waitFor();
  const { teamCode } = await statusOf(page);
  assert.notEqual(teamCode, "DEMO-DEMO");
  assert.equal(await code.textContent(), teamCode);
  await page.context().close();
});

test("the six seats are saved together, and names that no phone has are pointed out", async () => {
  await here.scout("Mia");
  await here.scout("theo");
  const page = await here.admin(), hint = (seat: string) => page.locator("#seat-hint-" + seat).textContent();
  assert.deepEqual(await Promise.all(SEATS.map(hint)), ["not joined yet", "not joined yet", "not joined yet", "", "", ""], "Sam is the admin");
  assert.equal(await button(page, "Save names").count(), 0, "nothing to save yet");
  await page.getByLabel("Red 1").fill(" Mia ");
  assert.deepEqual([await hint("red1"), await hint("blue1")], ["is there twice", "is there twice"]);
  await here.scout("mia", 0, { sameName: true });
  await page.getByLabel("Blue 1").fill("");
  await page.evaluate(() => dispatchEvent(new Event("online"))); // looks again at once
  await page.locator("#seat-hint-red1").getByText("2 phones have this name").waitFor();
  await page.getByLabel("Red 2").fill("Avery");
  await button(page, "Save names").click();
  await page.getByText("Saved. Phones with signal have it within five minutes.").waitFor();
  assert.deepEqual((await statusOf(page)).seats, { red1: "Mia", red2: "Avery", red3: "Priya", blue2: "Theo", blue3: "Sam" });
  assert.equal(await button(page, "Save names").count(), 0);
  await page.getByLabel("Red 3").fill("Nobody");
  await button(page, "Undo").click();
  assert.equal(await page.getByLabel("Red 3").inputValue(), "Priya");
  await page.context().close();
});

test("names somebody is typing stay when the screen looks at the server again, and untouched ones follow another admin", async () => {
  const page = await here.admin(), other = await here.admin({ name: "Priya" });
  await page.getByLabel("Red 1").fill("Mia");
  await other.getByLabel("Blue 3").fill("Lena");
  await button(other, "Save names").click();
  await other.getByText("Saved.").waitFor();
  await page.evaluate(() => dispatchEvent(new Event("online"))); // looks again at once
  await page.waitForFunction(() => document.querySelector<HTMLInputElement>("#seat-blue3")!.value === "Lena");
  assert.equal(await page.getByLabel("Red 1").inputValue(), "Mia");
  await button(page, "Save names").click();
  await page.getByText("Saved. Phones").waitFor();
  const { seats } = await statusOf(page);
  assert.deepEqual([seats.red1, seats.blue3], ["Mia", "Lena"]);
  await page.context().close();
  await other.context().close();
});

test("every phone says when it was seen and what was on it then, and those that somebody has to look after stand first", async () => {
  await here.scout("Avery");
  await here.scout("Mia", 2);
  await here.scout("Theo", 0, { unfinished: 1 });
  await here.scout("Zoe");
  await here.db.query("update app.devices set seen_at = now() - interval '3 hours' where name in ('Mia', 'Zoe')");
  const page = await here.admin(), rows = await page.locator("#phones .device").allInnerTexts();
  assert.deepEqual(rows.map(row => row.replace(/\s+/g, " ").replace(/before .* [AP]M/, "before 8:31 AM").trim()), [
    "Mia Seen 3 hours ago, 2 reports and photos were not sent yet. What it has saved since then is not known. It still has the forms and the schedule from before 8:31 AM. Remove",
    "Theo Seen just now, 1 report is not finished. Remove",
    "Sam Admin This device Seen just now, nothing waited on it then.", "Avery Seen just now, nothing waited on it then. Remove",
    "Zoe Seen 3 hours ago. What it has saved since then is not known. It still has the forms and the schedule from before 8:31 AM. Remove",
  ]);
  await page.getByText("1 phone still holds reports or photos that are not here yet: Mia (2). Take it to a signal and open the app.").waitFor();
  await page.context().close();
});

test("a phone is removed only after a question, is out at once, and nobody can remove the device in their own hand", async () => {
  const mia = await here.scout("Mia", 1), page = await here.admin();
  assert.equal(await button(page, "Remove Sam").count(), 0);
  await button(page, "Remove Mia").click();
  await page.getByText("Remove Mia? The device is signed out at once. What it has not sent stays on it until somebody joins there again.").waitFor();
  assert.ok("event" in (await mia("GET", "/api/bundle")));
  await sayYes(page, "Remove Mia");
  await page.getByText("Mia is off the list.").waitFor();
  assert.deepEqual(await mia("GET", "/api/bundle"), { error: "Join with the team code first." });
  assert.match(await page.evaluate(() => document.activeElement!.textContent!), /^1 phone or laptop/, "the keyboard has a place to stand");
  await page.context().close();
});

test("two devices of one scout can be told apart before one of them becomes an admin, because the other may be lost", async () => {
  await here.scout("Noor");
  await here.db.query("update app.devices set seen_at = now() - interval '3 hours', id = 'd_lost' where name = 'Noor'");
  for (const name of ["Noor", "Mia"]) await here.scout(name, 0, { sameName: true });
  const page = await here.admin(), options = await page.getByLabel("Or make a shared tablet an admin").locator("option").allInnerTexts();
  assert.deepEqual(options.toSorted(), ["Choose a device", "Mia", "Noor, seen 3 hours ago", "Noor, seen just now"]);
  await page.context().close();
});

test("a shared tablet becomes an admin for two hours, but not over other admins, says so on every screen, and gives it back with one tap", async () => {
  await here.scout("Mia");
  const page = await here.admin({ viewport: { width: 1280, height: 800 } }), tablet = await here.phone();
  await join(tablet, here.url, "Tablet 4");
  assert.equal(await tablet.getByRole("link", { name: "Setup" }).count(), 0);
  const lend = async () => {
    await lookAtServer(page);
    await page.getByLabel("Or make a shared tablet an admin").selectOption("Tablet 4");
    await button(page, "Make it an admin").click();
    await page.getByText("Tablet 4 is an admin for 2 hours.").waitFor();
  };
  await button(page, "Make it an admin").click();
  await page.getByText("Choose a device first.").waitFor();
  await lend();
  await page.getByText(/^Admin until \d+:\d\d [AP]M$/).waitFor();
  await resize(page, 1280, 800, "200%");
  assert.deepEqual((await faultsOn(page)).filter(({ where }) => where.includes("Admin until")), [], "no button lies over large letters");
  await resize(page, 1280, 800);
  assert.equal(await page.getByText(/^Admin until/).evaluate(mark => mark.getClientRects().length), 1, "and it stays in one piece");
  await tablet.reload();
  await tablet.getByRole("link", { name: "Setup" }).click();
  await tablet.getByText(/^Admin until \d+:\d\d [AP]M/).first().waitFor();
  await tablet.getByRole("heading", { name: "3 phones and laptops" }).waitFor();
  assert.deepEqual(await tablet.getByRole("button", { name: /^Remove/ }).evaluateAll(all => all.map(one => one.ariaLabel)), ["Remove Mia"], "no admin");
  for (const name of ["Invite an admin", "Links nobody has opened yet", "Links for a spreadsheet"]) assert.equal(await tablet.getByRole("heading", { name }).count(), 0, name);
  await press(tablet, "End it now");
  await tablet.getByRole("link", { name: "Setup" }).waitFor({ state: "detached" });
  assert.equal(await tablet.getByText(/^Admin until/).count(), 0);

  await lend();
  await button(page, "End admin Tablet 4").click();
  await sayYes(page, "End it");
  await page.getByText("Tablet 4 is no admin any more.").waitFor();
  assert.equal((await statusOf(page)).devices.find(({ name }) => name === "Tablet 4")!.admin, false);
  await Promise.all([page.context().close(), tablet.context().close()]);
});

test("a new admin gets a personal link that is shown once and can be copied, and it can be taken back", async () => {
  const page = await here.admin({ permissions: ["clipboard-read", "clipboard-write"] });
  await button(page, "Make a link").click();
  await page.getByText("Type the name of the person this link is for.").waitFor();
  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await page.keyboard.press("Enter");
  await page.getByText("Send this link to Priya and to nobody else. It is shown only now.").waitFor();
  await button(page, "Copy the link").click();
  await page.getByText("Copied").waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(link, new RegExp("^" + here.url + "/open#d_[0-9a-f]+\\.[\\w-]{43}$"));
  await page.getByRole("heading", { name: "Links nobody has opened yet" }).waitFor();
  assert.equal(await page.locator("#phones .device").count(), 1, "a link is no phone yet");
  await page.reload();
  await page.getByRole("heading", { name: "Invite an admin" }).waitFor();
  assert.equal(await page.getByText(link).count(), 0);

  await button(page, "Take back the link for Priya").click();
  await sayYes(page, "Take back the link");
  await page.getByText("The link for Priya does not work any more.").waitFor();
  const body = JSON.stringify({ invite: link.split("#")[1], name: "x", installation: "12345678" });
  assert.equal((await fetch(here.url + "/api/admin/open", { method: "POST", body })).status, 403);
  await page.context().close();
});

test("when the browser does not let the page copy, it says how to copy by hand, and one tap marks the whole link", async () => {
  const page = await here.admin();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await page.reload();
  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await button(page, "Make a link").click();
  await button(page, "Copy the link").click();
  await page.getByText("This browser does not let the app copy. Tap the text to mark it, then copy it.").waitFor();
  const link = page.locator(".copy .text");
  await link.click();
  assert.equal(await page.evaluate(() => getSelection()!.toString().trim()), await link.textContent());
  await page.context().close();
});

test("nothing dangerous happens with one tap, and a double tap is no answer either", async () => {
  await here.scout("Mia");
  await saveSetting(here.db, "exportKey", fingerprint("the key in a link"));
  const page = await here.admin();
  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await button(page, "Make a link").click();
  await page.getByRole("heading", { name: "Links nobody has opened yet" }).waitFor();
  /** Without what goes on by itself: other programs use the disk, and the server tries whether it can store something. */
  const stateOf = async () => JSON.stringify([{ ...(await statusOf(page)), room: 0 }, await here.db.query("select key, value from app.settings where key <> 'checkedAt' order by key")]);
  const before = await stateOf();
  for (const [name, yes, no] of [
    ["Use this event Practice", "Switch to Practice", "Keep Demo event"], ["Make a new code", "Make a new code", "Keep this one"],
    ["Remove Mia", "Remove Mia", "Keep it"], ["Take back the link for Priya", "Take back the link", "Keep it"],
    ["Make new links", "Make new links", "Not now"], ["Switch all links off", "Switch them off", "Keep them"],
  ] as const) {
    await doubleTap(button(page, name), yes);
    await page.waitForTimeout(200);
    assert.equal(await stateOf(), before, name);
    await button(page, no).click();
  }
  await page.context().close();
});

test("thirty phones stand in a short list until somebody wants to see all", async () => {
  await Promise.all(Array.from({ length: 30 }, (_, n) => here.scout("Scout " + n, n === 29 ? 1 : 0)));
  const page = await here.admin(), rows = page.locator("#phones .device");
  assert.equal(await rows.count(), 8);
  assert.match(await rows.first().innerText(), /Scout 29/);
  await button(page, "Show all 31").click();
  assert.equal(await rows.count(), 31);
  await button(page, "Show fewer").click();
  assert.equal(await rows.count(), 8);
  await page.context().close();
});
