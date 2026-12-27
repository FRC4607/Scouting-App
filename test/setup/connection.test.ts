// What happens when the connection is slow, drops in the middle or leads somewhere else. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { lookAtServer } from "../help/screens/scout.ts";
import { button, sayYes, setup, statusOf } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const SILENT = "The server does not answer. Check the signal and try again.";
const onTop = (page: Page) => page.locator(".right-now");

test("when the server does not answer at the start, the screen says so and tries again on a tap", async () => {
  const page = await here.admin();
  await page.route("**/api/admin/status", route => route.abort());
  await page.reload();
  await page.getByText(SILENT).waitFor();
  await page.unroute("**/api/admin/status");
  await button(page, "Try again").click();
  await page.getByText("Everything is in order.").waitFor();
  await page.context().close();
});

test("without signal everything stays on the screen, with the time it is from, and typed words are not lost", async () => {
  const page = await here.admin();
  await page.getByLabel("Red 1").fill("Mia");
  await page.context().setOffline(true);
  await lookAtServer(page);
  await onTop(page).getByText(/The server does not answer\. Check the signal and try again\. This page shows how it was at \d+:\d\d [AP]M\./).waitFor();
  assert.equal(await page.getByText("Everything is in order.").count(), 0, "nobody knows that now");
  await button(page, "Save names").click();
  await page.locator("#scouts").getByText(SILENT).waitFor();
  assert.equal(await page.getByLabel("Red 1").inputValue(), "Mia");
  assert.equal(await page.locator(".code").textContent(), "DEMO-DEMO");
  await page.context().setOffline(false);
  await page.getByText("Everything is in order.").waitFor({ timeout: 10_000 }); // the screen notices by itself that the signal is back
  await button(page, "Save names").click();
  await page.getByText("Saved. Phones with signal").waitFor();
  assert.equal(await onTop(page).getByText("The server does not answer.").count(), 0);
  assert.equal((await statusOf(page)).seats.red1, "Mia");
  await page.context().close();
});

test("when only the answer gets lost, the screen says so and then shows what was really done", async () => {
  const page = await here.admin();
  await page.route("**/api/admin/settings", async route => {
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Make a new code").click();
  await sayYes(page, "Make a new code");
  await page.locator("#scouts").getByText(SILENT).waitFor();
  const { teamCode } = await statusOf(page);
  assert.notEqual(teamCode, "DEMO-DEMO");
  const shows = (code: string) => document.querySelector(".code")!.textContent === code;
  await page.waitForFunction(shows, teamCode, { timeout: 10_000 }); // at once, and not only when the screen looks by itself again
  await page.context().close();
});

test("on a slow connection a button works once, however often it is pressed", async () => {
  const page = await here.admin();
  const pressed = Promise.withResolvers<void>();
  let asked = 0;
  await page.route("**/api/admin/invites", async route => {
    asked++;
    await pressed.promise;
    await route.continue();
  });
  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await button(page, "Make a link").click();
  for (let n = 0; n < 5; n++) await button(page, "One moment").click({ force: true });
  pressed.resolve();
  await page.getByText("Send this link to Priya and to nobody else.").waitFor();
  assert.equal(asked, 1);
  await page.context().close();
});

test("an old answer that comes late never takes the place of a newer one", async () => {
  const page = await here.admin();
  const held = Promise.withResolvers<void>(), hasOld = Promise.withResolvers<void>();
  await page.route("**/api/admin/status", async route => {
    const old = await route.fetch(); // from before the change
    hasOld.resolve();
    await held.promise;
    await route.fulfill({ response: old });
  }, { times: 1 });
  await lookAtServer(page);
  await hasOld.promise;
  await button(page, "Use this event Practice").click();
  await sayYes(page, "Switch to Practice");
  await page.getByText("Practice is active now.").waitFor();
  held.resolve();
  await page.waitForTimeout(500);
  assert.equal((await page.locator("#event h3").first().textContent())!.trim(), "Practice");
  await page.context().close();
});

test("when the answers to two changes come in the wrong order, the screen shows both of them all the same", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/designs/pit", async route => {
    const answer = await route.fetch(); // from before the second change
    await slow.promise;
    await route.fulfill({ response: answer });
  });
  const isOff = (slug: string) => page.locator("#forms li", { has: page.locator("#design-" + slug) }).getByText("Not on the phones.")
    .waitFor({ timeout: 10_000 }); // long before the next look at the server
  await button(page, "Take off the phones Pit").click();
  await sayYes(page, "Take it off");
  await button(page, "One moment").waitFor();
  await button(page, "Take off the phones Ranking").click();
  await sayYes(page, "Take it off");
  await isOff("ranking");
  slow.resolve();
  await isOff("pit");
  await isOff("ranking");
  await page.context().close();
});

test("an answer that comes late leaves the keyboard to somebody who is typing somewhere else by then", async () => {
  here.blueAlliance.events["2027ilch"] = { name: "Chicago", day: "2027-03-11", teams: [{ number: "111", name: "WildStang" }], matches: [] };
  const page = await here.admin(), box = page.getByLabel("Red 1");
  for (const [address, first, yes, words] of [
    ["settings", "Make a new code", "Make a new code", "This is the new code."],
    ["settings", "Use this event Practice", "Switch to Practice", "Practice is active now."],
    ["designs/pit", "Take off the phones Pit", "Take it off", "Not on the phones. Its reports stay."],
    ["designs/pit", "Move Pit up", "", "Moved up."],
    ["event", "Load", "Load 2027ilch", "Chicago is active now"],
    ["invites", "Make a link", "", "Send this link to Priya"],
  ] as const) {
    const slow = Promise.withResolvers<void>();
    await page.route("**/api/admin/" + address, async route => { await slow.promise; await route.continue(); }, { times: 1 });
    await page.getByPlaceholder("Event key").fill("2027ilch");
    if (address === "invites") await page.getByLabel("First name of the new admin").fill("Priya");
    await button(page, first).click();
    if (yes) await sayYes(page, yes);
    await box.fill("Mi");
    slow.resolve();
    await page.getByText(words).waitFor();
    await page.keyboard.type("a");
    assert.equal(await box.inputValue(), "Mia", words);
  }
  await page.context().close();
});

test("the page stays where somebody has scrolled to while the answer was on its way", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>(), main = page.locator("main");
  await page.route("**/api/admin/designs/pit", async route => { await slow.promise; await route.continue(); });
  await button(page, "Take off the phones Pit").click();
  await sayYes(page, "Take it off");
  await button(page, "One moment").waitFor();
  await main.evaluate(main => { main.scrollTop = 0; });
  slow.resolve();
  await page.waitForFunction(() => document.activeElement!.id === "design-pit"); // the keyboard has a place all the same
  assert.equal(await main.evaluate(main => main.scrollTop), 0);
  await page.context().close();
});

test("a name that somebody types while the others are being saved stays in its box", async () => {
  const page = await here.admin(), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/settings", async route => { await slow.promise; await route.continue(); });
  await page.getByLabel("Red 1").fill("Mia");
  await button(page, "Save names").click();
  await page.getByLabel("Red 2").fill("Theo");
  slow.resolve();
  await page.getByText("Saved. Phones with signal").waitFor();
  assert.equal(await page.getByLabel("Red 2").inputValue(), "Theo");
  await button(page, "Save names").click();
  await button(page, "Save names").waitFor({ state: "detached" });
  const { red1, red2 } = (await statusOf(page)).seats;
  assert.deepEqual([red1, red2], ["Mia", "Theo"]);
  await page.context().close();
});

test("the page of a Wi-Fi that wants somebody to sign in is not taken for an answer", async () => {
  const page = await here.admin();
  await page.route("**/{api,export}/**", route => route.fulfill({ status: 200, contentType: "text/html", body: "<h1>Sign in to the Wi-Fi</h1>" }));
  await lookAtServer(page);
  await onTop(page).getByText("The server does not answer.").waitFor();
  await button(page, "Match as CSV").click();
  await page.locator("#tables").getByText(SILENT).waitFor();
  await button(page, "A whole match, One report is about").click();
  await page.getByRole("textbox", { name: "Title" }).fill("Fouls");
  await button(page, "Add it").click();
  await page.locator("#forms").getByText(SILENT).waitFor();
  assert.equal(await page.getByText("Sign in to the Wi-Fi").count(), 0);
  await page.unroute("**/{api,export}/**");
  await onTop(page).getByRole("button", { name: "Try again" }).click();
  await page.getByText("Everything is in order.").waitFor({ timeout: 10_000 });
  await page.context().close();
});

test("an admin who was removed meanwhile reads why nothing works any more, and keeps what was typed", async () => {
  const page = await here.admin(), other = await here.admin({ name: "Priya" });
  await page.getByLabel("Red 1").fill("Mia");
  await button(other, "Remove Sam").click();
  await sayYes(other, "Remove Sam");
  await other.getByText("Sam is off the list.").waitFor();
  await button(page, "Save names").click();
  await page.locator("#scouts").getByText("Join with the team code first.").waitFor();
  assert.equal(await page.getByLabel("Red 1").inputValue(), "Mia");
  await onTop(page).getByText("Join with the team code first.").waitFor();
  await page.context().close();
  await other.context().close();
});

test("the screen looks at the server by itself while somebody sees it, and shows what changed", async () => {
  const page = await here.admin();
  await page.clock.install();
  await page.reload();
  await page.getByText("Everything is in order.").waitFor();
  await here.scout("Mia", 1);
  await page.clock.fastForward(31_000);
  await onTop(page).getByText("1 phone still holds reports or photos that are not here yet: Mia (1).").waitFor();
  assert.equal(await page.getByText("All sent").count(), 0, "that is true for this laptop only, and would be read as the state of all phones");
  await page.context().close();
});

test("a problem in our own server is one plain sentence as well", async () => {
  const page = await here.admin(), real = console.error;
  console.error = () => {}; // the server writes it into its log
  await here.db.query("alter table app.devices rename to away");
  try {
    await page.evaluate(() => dispatchEvent(new Event("online")));
    await onTop(page).getByText("The server had a problem. Nothing on your phone is lost. Try again in a minute.").waitFor();
  } finally {
    await here.db.query("alter table app.away rename to devices");
    console.error = real;
  }
  await page.context().close();
});
