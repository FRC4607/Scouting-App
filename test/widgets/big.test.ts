import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { breathe, fingersOn, middleOf, tap } from "../help/hands.ts";
import { countsOn } from "../help/screens/scout.ts";
import { answersOf, LAPTOP, PHONE, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, stored, example, button } = useGallery();

/** The three questions with big buttons in start/match.json. */
async function counts() {
  const all = await stored();
  return { auto: all.q_7b5aaf2d2d76, teleop: all.q_c7dba2f1fc3d, broke: all.q_26460decf7eb };
}
const AUTO = "Auto cycles, add one", TELEOP = "Teleop cycles, add one", BROKE = "Broke down?";
const text = async (place: Locator) => (await place.innerText()).replace(/\s+/g, " ").trim();

/* ---------- counting ---------- */

test("a big button counts when the finger goes down and not again when it goes up", async () => {
  const page = await openForm("match"), finger = await fingersOn(page);
  await finger.down(await middleOf(button(AUTO)));
  assert.equal((await counts()).auto, 1);
  await finger.up();
  await page.waitForTimeout(400);
  assert.equal((await counts()).auto, 1);
});

test("two thumbs on two big buttons both count", async () => {
  const page = await openForm("match"), finger = await fingersOn(page);
  const left = await middleOf(button(AUTO)), right = await middleOf(button(TELEOP));
  await finger.down(left);
  await finger.down(left, right);
  await finger.up();
  assert.deepEqual(await counts(), { auto: 1, teleop: 1, broke: false });
});

test("two thumbs that slide apart do not zoom the page", async () => {
  const page = await openForm("eight"), finger = await fingersOn(page);
  const left = await middleOf(button("Auto high, add one")), right = await middleOf(button("Passes, add one"));
  await finger.down(left);
  await finger.down(left, right);
  for (let step = 1; step <= 8; step++) await finger.move({ x: left.x, y: left.y - step * 6 }, { x: right.x, y: right.y + step * 6 });
  await finger.up();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => visualViewport!.scale), 1);
  const answers = await stored();
  assert.deepEqual([answers.q_counter_auto_high, answers.q_counter_passes], [1, 1]);
});

test("twenty fast taps count twenty, although the finger slides a little every time", async () => {
  const page = await openForm("match"), finger = await fingersOn(page), place = await middleOf(button(TELEOP));
  for (let n = 0; n < 20; n++) {
    await finger.down(place);
    await finger.move({ x: place.x + 25, y: place.y + 25 });
    await finger.up();
  }
  await page.waitForTimeout(400);
  assert.equal((await counts()).teleop, 20);
});

/** As when a phone gets the right time from the network. */
const setClockBack = (page: Page) => page.evaluate(() => {
  const now = Date.now;
  Date.now = () => now() - 60_000;
});

test("taps count also after the clock of the phone was set back", async () => {
  const page = await openForm("match"), place = await middleOf(button(AUTO));
  await setClockBack(page);
  for (let n = 0; n < 3; n++) await page.touchscreen.tap(place.x, place.y);
  assert.equal((await counts()).auto, 3);
});

test("so do answers on a page that scrolls", async () => {
  const page = await openForm("match");
  await turnPage(page, "Next: Finish");
  await setClockBack(page);
  await button("4, Driver rank").tap();
  assert.equal(await button("4, Driver rank").getAttribute("aria-pressed"), "true");
});

test("the edge of a big button counts too", async () => {
  const page = await openForm("match"), { x, y, width, height } = (await button(AUTO).boundingBox())!;
  for (const across of [x + 8, x + width - 8]) for (const down of [y + 8, y + height - 8]) await page.touchscreen.tap(across, down);
  assert.equal((await counts()).auto, 4);
});

test("a tap into the gap between two big buttons counts for one of them", async () => {
  // Chrome moves a finger to the nearest button by itself, Safari does not. A mouse is never moved, so it shows the difference.
  const page = await openForm("eight", {}, { width: 320, height: 568 }), keys = page.locator(".big-key");
  const [first, right, below] = await Promise.all([0, 1, 2].map(async n => (await keys.nth(n).boundingBox())!));
  await page.mouse.click((first!.x + first!.width + right!.x) / 2, first!.y + 20);
  await page.mouse.click(first!.x + 20, (first!.y + first!.height + below!.y) / 2);
  const { q_counter_auto_cycles: a, q_counter_teleop_cycles: b, q_counter_auto_high: c } = await stored();
  assert.equal(Number(a) + Number(b) + Number(c), 2);
});

test("the mouse counts once for every press, and only with the left button", async () => {
  await openForm("match", {}, LAPTOP);
  await button(AUTO).click();
  await button(AUTO).dblclick();
  await button(AUTO).click({ button: "right" });
  await button(AUTO).click({ button: "middle" });
  assert.equal((await counts()).auto, 3);
});

test("the keyboard counts once for every press", async () => {
  const page = await openForm("match", {}, LAPTOP);
  await button(AUTO).focus();
  for (const key of ["Enter", "Space", "Enter"]) await page.keyboard.press(key);
  assert.equal((await counts()).auto, 3);
});

test("a click without a finger counts, because screen readers send one", async () => {
  await openForm("match");
  for (const name of [AUTO, BROKE]) await button(name).evaluate((element: HTMLElement) => element.click());
  assert.deepEqual(await counts(), { auto: 1, teleop: 0, broke: true });
});

test("a big yes or no changes with every tap", async () => {
  const page = await openForm("match"), seen = [];
  for (let n = 0; n < 3; n++) {
    await tap(button(BROKE));
    seen.push((await counts()).broke);
    await breathe(page);
  }
  assert.deepEqual(seen, [true, false, true]);
});

/* ---------- the highest value, and no answer ---------- */

test("a big button stops at the highest value and says so", async () => {
  await open("", PHONE);
  const place = example("big", "Highest value, no answer and still empty"), climbs = button("Climbs, add one", place);
  await tap(climbs);
  assert.equal((await answersOf(place)).q_counter_climbs, 3);
  assert.match(await text(climbs), /This is the highest value/);
});

test("a big button that cannot count any more looks off, also while a finger is on it", async () => {
  const page = await open("", PHONE), place = example("big", "Highest value, no answer and still empty");
  const lookOf = (name: string) =>
    button(name, place).evaluate(element => getComputedStyle(element).backgroundColor + " " + getComputedStyle(element).borderStyle);
  const off = await lookOf("Climbs, add one");
  assert.notEqual(off, await lookOf("Passes, add one"));
  await (await fingersOn(page)).down(await middleOf(button("Climbs, add one", place)));
  assert.equal(await lookOf("Climbs, add one"), off, "it must not flash as if it had counted");
});

test("a big button without an answer shows a dash and not a zero", async () => {
  await open("", PHONE);
  const place = example("big", "Highest value, no answer and still empty"), passes = button("Passes, add one", place);
  assert.match(await text(passes), /–$/);
  assert.equal((await answersOf(place)).q_counter_passes, null);
  await tap(passes);
  assert.equal((await answersOf(place)).q_counter_passes, 1);
});

/* ---------- Undo and the check before saving ---------- */

test("Undo says what it takes back and takes back one tap at a time", async () => {
  const page = await openForm("match"), undo = page.locator(".undo"), said = [];
  for (const name of [AUTO, TELEOP, TELEOP, BROKE]) await tap(button(name));
  for (let n = 0; n < 5; n++) {
    said.push(await text(undo.locator("small")));
    await tap(undo);
  }
  assert.deepEqual(said, ["Broke down? Yes", "Teleop cycles 2", "Teleop cycles 1", "Auto cycles 1", "Nothing tapped yet"]);
  assert.deepEqual(await counts(), { auto: 0, teleop: 0, broke: false });
});

test("the last page repeats every count with minus and plus and says which ones nobody tapped", async () => {
  const page = await openForm("match");
  await tap(button(TELEOP));
  await turnPage(page, "Next: Finish");
  const check = page.getByRole("region", { name: "Check the counts" });
  assert.equal(await countsOn(page), "Auto cycles Not tapped 0, Teleop cycles 1, Broke down? Not tapped No Yes");
  for (const name of ["One more, Auto cycles", "One less, Teleop cycles", "One less, Teleop cycles", "Yes, Broke down?"]) await tap(button(name, check));
  assert.deepEqual(await counts(), { auto: 1, teleop: 0, broke: true });
  assert.equal(await check.getByText("Not tapped").count(), 0);
});

test("a count can also be typed there, but not above its highest value, and what is no count changes nothing", async () => {
  const page = await openForm("every");
  await turnPage(page, "Next: Small");
  const field = page.getByRole("textbox", { name: "Big count" }), count = async () => (await stored()).q_counter_big_count;
  await field.click();
  await page.keyboard.type("12"); // over the 0, which is marked
  assert.equal(await count(), 12);
  await field.fill("");
  assert.equal(await count(), 12, "somebody is about to type another one");
  for (const nonsense of ["x", "-3", "2.5"]) await field.fill(nonsense);
  await field.press("Enter");
  assert.deepEqual([await count(), await field.inputValue()], [12, "12"]);
  await field.fill("99");
  await field.press("Enter");
  assert.deepEqual([await count(), await field.inputValue()], [50, "50"]);
});
