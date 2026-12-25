// The frame of the editor: the way to all the other forms, how saving is going, undo and redo, and the panel on a narrow screen.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { savingInWords } from "../../src/app/editor/saving.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import {
  begin, draftOf, edit, fillPanel, inSight, itemOn, itemsOn, LAPTOP, openEditor, PHONE, pick, saved, stateOn, turnTo,
} from "../help/screens/canvas.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { AUTO_ID, COMMENTS_ID, TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

/* ---------- how saving is going ---------- */

test("the state of saving is said in words, whatever has happened", () => {
  const said = (now: Partial<Parameters<typeof savingInWords>[0]>) =>
    savingInWords({ changes: 0, isFirst: false, waiting: 0, isOnline: true, trouble: "", isRefused: false, others: [], ...now });
  assert.equal(said({}), "Nothing to publish");
  assert.equal(said({ changes: 1 }), "1 change saved, not published");
  assert.equal(said({ changes: 3 }), "3 changes saved, not published");
  assert.equal(said({ changes: 3, waiting: 1 }), "3 changes, saving");
  assert.equal(said({ waiting: 1 }), "Saving", "what was undone has to be saved as well");
  assert.equal(said({ changes: 1, isFirst: true }), "Saved, not published", "a first version is one change, however much is in it");
  assert.equal(said({ changes: 1, isFirst: true, waiting: 2 }), "Saving");
  const gone = { changes: 3, isOnline: false, trouble: "The server does not answer. Check the signal and try again." };
  assert.equal(said({ ...gone, waiting: 2 }), "No signal. 2 changes are only on this device. They are sent by themselves.");
  assert.equal(said({ ...gone, waiting: 1 }), "No signal. 1 change is only on this device. It is sent by itself.");
  assert.equal(said(gone), "No signal. 3 changes saved, not published.");
  const refusal = "Only an admin can do this.";
  assert.equal(said({ changes: 3, waiting: 2, trouble: refusal }), refusal + " 2 changes are only on this device.");
  assert.equal(said({ changes: 2, isRefused: true }), "One change could not be saved and was taken back. 2 changes saved, not published.");
  assert.equal(said({ changes: 2, others: ["Priya"] }), "2 changes saved, not published. Priya is working on it too.");
  assert.equal(said({ changes: 2, others: ["Priya", "Theo"] }), "2 changes saved, not published. Priya and Theo are working on it too.");
});

/* ---------- on the screen ---------- */

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const tabs = (page: Page) => page.getByRole("navigation", { name: "Forms and screens" }).getByRole("link");
const label = (part: string, to: string) => ({ do: "set" as const, part, key: "label", to });

test("a tab leads to every form, every result screen and the look, and a dot says what is not published", async () => {
  const page = await begin(here, "match");
  assert.deepEqual(await tabs(page).allInnerTexts(), ["Match", "Pit", "Ranking", "Look", "Teams", "Event board", "Team page"]);
  assert.equal(await page.getByRole("link", { name: "Match", exact: true }).getAttribute("aria-current"), "page");
  assert.equal(await page.locator(".state b").innerText(), "Version 1 is live");
  assert.equal(await stateOn(page), "Nothing to publish");
  await pick(page, "Auto cycles");
  await button(page, "Copy").click();
  await tabs(page).nth(1).click(); // at once, before the change was sent
  await page.locator(".device .bumper", { hasText: "Pit" }).waitFor();
  const dot = page.getByRole("link", { name: "Match not published", exact: true });
  await dot.waitFor({ timeout: 10_000 }); // long before the next look at the server
  assert.equal(await page.title(), "Edit Pit, CIS Scouting");
  assert.equal(await stateOn(page), "Nothing to publish");
  await page.goBack();
  await saved(page);
  assert.equal((await itemsOn(page)).length, 4);
  await page.getByRole("link", { name: "Back to Setup" }).click();
  await page.getByRole("heading", { name: "Setup" }).waitFor();
});

test("it says which version is live, and when no phone offers it", async () => {
  await publishNow(here, "ranking", (doc: FormDoc) => ({ ...doc, title: "Places" }));
  await putAway(here, "ranking");
  const page = await begin(here, "ranking");
  await page.locator(".state b", { hasText: "Version 2 is off the phones" }).waitFor();
});

test("undo and redo lead to the page where something has changed, also with the keys that everybody knows", async () => {
  const page = await begin(here, "match");
  await turnTo(page, "Finish");
  await pick(page, "Comments");
  await button(page, "Move up").click();
  await turnTo(page, "Match");
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  await page.locator(".editor > [role=status]", { hasText: "Undone" }).waitFor({ state: "attached" });
  await turnTo(page, "Match");
  await page.keyboard.press("Control+Shift+Z");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Comments", "Defense rank"]);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  await page.keyboard.press("Control+y");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Comments", "Defense rank"]);
  assert.equal(await button(page, "Redo").getAttribute("aria-disabled"), "true");
  await turnTo(page, "Match");
  await page.keyboard.press("Control+y");
  assert.equal((await itemsOn(page))[0], "Auto cycles", "without anything to do it leads nowhere");
  await saved(page);
});

test("after Undo the panel does not go on about something that is gone", async () => {
  const page = await begin(here, "match");
  await pick(page, "Auto cycles");
  await button(page, "Copy").click();
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.equal(await page.locator(".panel h2").first().innerText(), "Match");
  await saved(page, /Nothing to publish/);
});

test("publish and history open their sheets, and publish only when there is something to publish", async () => {
  const page = await begin(here, "match"), sheet = page.locator("dialog[open]");
  await button(page, "Publish").click({ force: true });
  assert.equal(await sheet.count(), 0);
  await button(page, "History").click();
  await sheet.getByRole("heading", { name: /^History/ }).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await button(page, "Publish").click();
  await sheet.getByRole("heading", { name: /^Publish/ }).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator(".tools").count(), 1, "Escape has closed the sheet and nothing else");
});

/* ---------- signal, the server and other admins ---------- */

test("without signal the work goes on, and it is sent as soon as there is signal again", async () => {
  const page = await begin(here, "match");
  await page.context().setOffline(true);
  await saved(page, /^No signal. Nothing to publish.$/);
  await page.locator(".editor > [role=status]", { hasText: "No signal" }).waitFor({ state: "attached" }); // a screen reader says it too
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await button(page, "Copy").click();
  await saved(page, /^No signal. 2 changes are only on this device. They are sent by themselves.$/);
  assert.deepEqual(await draftOf(here, "match"), []);
  await page.context().setOffline(false);
  await saved(page);
  assert.deepEqual((await draftOf(here, "match")).map(one => one.do), ["move", "add"]);
});

test("when it cannot be opened without signal it says so, with what waits on this device", async () => {
  const page = await begin(here, "match");
  await page.context().setOffline(true);
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await saved(page, /1 change is only on this device/);
  await page.route("**/api/**", route => route.abort());
  await page.context().setOffline(false);
  await page.reload();
  await page.getByText("The editor needs a signal to open. No signal. 1 change is only on this device. It is sent by itself.").waitFor();
  await page.unroute("**/api/**");
  await saved(page);
  assert.deepEqual(await itemsOn(page), ["Teleop cycles", "Auto cycles", "Broke down?"]);
});

test("a change that the server refuses is taken back, and a form that is not there is named", async () => {
  const page = await begin(here, "match");
  await page.route("**/edits", route => route.fulfill({ status: 400, json: { error: "The server could not read this change." } }));
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await saved(page, /^One change could not be saved and was taken back. Nothing to publish.$/);
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  await page.unroute("**/edits");
  await page.goto(here.url + "/edit/nothing");
  await page.getByText(/There is no form, result screen or look with this name/).waitFor();
  assert.equal(await tabs(page).count(), 7, "all others are still one tap away");
});

test("two admins work on one form at the same time, and each sees what the other one does", async () => {
  const sam = await begin(here, "match"), priya = await edit(here, "match", { ...LAPTOP, name: "Priya" });
  await pick(sam, "Auto cycles");
  await button(sam, "Move down").click();
  await pick(priya, "Broke down?");
  await button(priya, "Copy").click();
  await saved(sam, /Priya is working on it too/);
  await saved(priya, /Sam is working on it too/);
  const both = ["Teleop cycles", "Auto cycles", "Broke down?", "Broke down? copy"];
  assert.deepEqual([await itemsOn(sam), await itemsOn(priya)], [both, both]);
});

test("who has worked on it an hour ago is not named", async () => {
  const page = await begin(here, "match", [label(AUTO_ID, "Fuel in auto")]);
  await here.db.query("update app.draft_edits set by = 'Priya', at = now() - interval '6 minutes'");
  await openEditor(page, "match");
  await saved(page);
  assert.equal(await stateOn(page), "1 change saved, not published");
  await here.db.query("update app.draft_edits set at = now() - interval '4 minutes'");
  await openEditor(page, "match");
  await page.getByText("1 change saved, not published. Priya is working on it too.").waitFor();
});

/* ---------- a narrow screen ---------- */

const highOf = (page: Page, place: string) => page.locator(place).first().evaluate(element => element.getBoundingClientRect().height);

test("on a phone the panel comes up from below, and the item it is about stays in sight above it", async () => {
  const page = await begin(here, "match", [], PHONE), panel = page.locator(".panel");
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.getByRole("group", { name: "Size" }).isVisible(), false);
  assert.ok(await highOf(page, ".buttons") <= 48, "all buttons in one row");
  assert.equal((await page.locator(".device").boundingBox())!.width, 390);

  await turnTo(page, "Finish");
  await itemOn(page, "Comments").tap();
  await panel.waitFor();
  assert.equal(await page.locator(".top").isVisible() || await page.locator(".bar").isVisible(), false, "the two lines on top make room");
  assert.ok(await highOf(page, ".panel") <= 422, "half of the screen at most");
  for (const place of ["#item-" + COMMENTS_ID, ".tools", ".plus"]) await inSight(page, place);
  assert.equal(await page.evaluate(() => document.activeElement!.matches("input, textarea")), false, "a tap opens no keyboard");
  await button(page, "Close").tap();
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.locator(".top").isVisible(), true);

  await button(page, "Form").tap();
  assert.equal(await panel.getByRole("heading").first().innerText(), "Match");
  await page.locator(".device .bumper").tap();
  assert.equal(await panel.isVisible(), false, "a tap beside everything closes it too");
  await itemOn(page, "Driver rank").tap();
  await page.keyboard.press("Escape");
  assert.deepEqual([await panel.isVisible(), await page.locator(".tools").count()], [false, 0], "and so does Escape");
});

test("the panel stands on the keyboard of a phone, and the item is still in sight", async () => {
  const page = await begin(here, "match", [], { ...PHONE, viewport: { width: 360, height: 640 } });
  await turnTo(page, "Finish");
  await itemOn(page, "Comments").tap();
  await fillPanel(page);
  // Only a real phone has a keyboard. This is what its browser says when it comes up.
  await page.evaluate(() => {
    Object.defineProperty(visualViewport, "height", { value: 360, configurable: true });
    Object.defineProperty(visualViewport, "offsetTop", { value: 40, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  const box = await page.locator(".editor").boundingBox(), panel = (await page.locator(".panel").boundingBox())!;
  assert.deepEqual(box, { x: 0, y: 40, width: 360, height: 360 });
  assert.deepEqual([panel.height, panel.y + panel.height], [180, 400], "half of what is left, and right above the keyboard");
  await inSight(page, ".hit[aria-current]");
  await page.evaluate(() => {
    for (const [key, value] of [["scale", 2], ["height", 200]]) Object.defineProperty(visualViewport, key!, { value, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  assert.deepEqual(await page.locator(".editor").boundingBox(), box, "whoever zooms in to read does not want everything to change");
});

test("nothing on the canvas lies over the panel, and its title and the way out of it stay in sight", async () => {
  const page = await begin(here, "match", [], PHONE);
  await itemOn(page, "Teleop cycles").tap();
  await fillPanel(page);
  await page.locator(".canvas").evaluate(canvas => { canvas.scrollTop = 0; }); // the picked item is behind the panel now
  await inSight(page, ".panel");
  await page.locator(".panel").evaluate(panel => { panel.scrollTop = 700; });
  await inSight(page, ".close");
  const [title, around] = [(await page.locator(".panel h2").boundingBox())!, (await page.locator(".panel").boundingBox())!];
  assert.ok(title.y >= around.y && title.y < around.y + 5, "the title stands at the upper end");
  await itemOn(page, "Auto cycles").tap();
  assert.equal(await page.locator(".panel").evaluate(panel => panel.scrollTop), 0, "the panel of another item begins at its top");
  await button(page, "Close").tap();
  assert.equal(await page.locator(".panel").isVisible(), false);
});

test("on a phone More leads to Try it and to the history, and the open tab is in sight", async () => {
  const page = await begin(here, "team", [], PHONE), more = page.locator("dialog[open]");
  await inSight(page, ".top [aria-current]");
  await button(page, "Screen").waitFor();
  await button(page, "More").tap();
  await more.waitFor();
  assert.deepEqual(await more.getByRole("button").allInnerTexts(), ["History"], "only a form can be tried");
  await openEditor(page, "match");
  await button(page, "More").tap();
  await more.getByRole("button", { name: "Try it" }).click();
  await page.getByText("Practice only, nothing is saved").waitFor();
  await more.waitFor({ state: "detached" });
  const { y, height } = (await page.locator(".device .savebar").boundingBox())!;
  assert.ok(Math.abs(y + height - 844) < 1, "the button at the bottom is where it is on a real phone");
  assert.ok(await highOf(page, ".cell") > 100);
});

/* ---------- to see, to hit and to hear ---------- */

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " everything is big enough, readable and inside the screen, from 360 to 1280 px", async () => {
    await publishNow(here, "look", () => look);
    const page = await begin(here, "match"), sizes = [[360, 640], [390, 844], [899, 700], [900, 700], [1280, 720]] as const;
    const check = async (state: string) => {
      for (const [width, height] of sizes) {
        await resize(page, width, height);
        assert.deepEqual(await faultsOn(page), [], name + ", " + state + ", " + width + " px");
      }
      await resize(page, 1280, 720);
    };
    await check("a form as it opens");
    await pick(page, "Auto cycles");
    await button(page, "Move down").click();
    await check("an item is picked");
    await button(page, "Try it").click();
    await check("Try it");
    for (const slug of ["team", "board", "look"]) {
      await openEditor(page, slug);
      await check(slug);
    }
    });

test("a screen reader finds the title, the tabs, the items and the tools by their names", async () => {
  const page = await begin(here, "match", [label(AUTO_ID, "Fuel in auto"), label(TELEOP_ID, "Fuel later")]);
  await pick(page, "Fuel in auto");
  const spoken = (await spokenOn(page)).map(({ role, name }) => role + " " + name);
  for (const one of [
    "heading Edit Match", "navigation Forms and screens", "link Back to Setup", "link Match not published", "link Pit",
    "button Undo", "button Redo", "group Size", "button Phone", "button Try it", "button Publish", "navigation Pages of this form",
    "button Edit Fuel in auto, Counter", "group Tools for Fuel in auto", "button Move down", "button Copy", "button Remove",
    "button Add below Fuel in auto", "button Edit Fuel later, Counter", "button Add a question", "complementary Settings",
  ]) assert.ok(spoken.includes(one), one + " is not in " + spoken.join(" | "));
  assert.equal(spoken.filter(one => one.includes("add one")).length, 0, "nothing below the handles is read out");
});
