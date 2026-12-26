import assert from "node:assert/strict";
import { test } from "node:test";
import { fingersOn, middleOf, pressByVoice, scrollFrom, tap } from "../help/hands.ts";
import { answersOf, LAPTOP, PHONE, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, stored, example, button } = useGallery();

const JUMP = "With a second button"; // the example that most tests use; it starts at 12
const MORE = "One more, Teleop cycles", FIVE = "+5, Teleop cycles", LESS = "One less, Teleop cycles";
const press = (name: string) => button(name, example("counter", JUMP));
const countOf = async (name: string) => Object.values(await answersOf(example("counter", name)))[0];

test("a counter counts once per tap, adds more with its second button, and stops at both ends", async () => {
  await open("", PHONE);
  await tap(press(MORE));
  assert.equal(await countOf(JUMP), 13);
  await tap(press(FIVE));
  await tap(press(LESS));
  assert.equal(await countOf(JUMP), 17);

  const name = "At its highest value", full = example("counter", name);
  await tap(button("One more, Climbs", full));
  await tap(button("+2, Climbs", full));
  assert.equal(await countOf(name), 3);
  await tap(button("One less, Climbs", full));
  await tap(button("+2, Climbs", full));
  assert.equal(await countOf(name), 3, "a jump stops at the highest value");

  await tap(button("One less, Auto cycles", example("counter", "Start")));
  assert.equal(await countOf("Start"), 0);
});

test("two thumbs on two counters both count, and so does a finger that slides sideways", async () => {
  const page = await open("", PHONE), finger = await fingersOn(page), more = await middleOf(press(MORE)), five = await middleOf(press(FIVE));
  await finger.down(more);
  await finger.down(more, five);
  await finger.up();
  assert.equal(await countOf(JUMP), 18);
  await finger.down(more);
  for (let step = 1; step <= 4; step++) await finger.move({ x: more.x - step * 15, y: more.y });
  await finger.up();
  assert.equal(await countOf(JUMP), 19);
});

test("a counter counts once for a press with the mouse, the keyboard and a screen reader", async () => {
  await open("", LAPTOP);
  await press(MORE).click();
  await press(MORE).click({ button: "right" });
  await press(MORE).press("Enter");
  await press(MORE).press("Space");
  await press(MORE).evaluate((element: HTMLElement) => element.click());
  assert.equal(await countOf(JUMP), 16);
});

test("a screen reader that presses like a mouse counts once: on a big button, on a small one, and at the check before saving", async () => {
  const page = await openForm("every", {}, LAPTOP);
  await pressByVoice(button("Big count, add one"));
  await turnPage(page, "Next: Small");
  for (const name of ["One more, Big count", "One more, Small count", "+5, Small count", "One less, Small count"])
    await pressByVoice(button(name));
  const seen = await stored();
  assert.deepEqual([seen.q_counter_big_count, seen.q_counter_small_count], [2, 5]);
});

test("when the page moves under a finger, the click that comes down on another button counts nothing", async () => {
  await open("", PHONE);
  await tap(press(MORE));
  await press(FIVE).dispatchEvent("click", { detail: 1 });
  assert.equal(await countOf(JUMP), 13);
});

test("a mouse that is only let go over a counter does not count", async () => {
  const page = await open("", LAPTOP), { x, y } = await middleOf(press(MORE));
  await page.mouse.move(x, y - 80);
  await page.mouse.down();
  await page.mouse.move(x, y);
  await page.mouse.up();
  assert.equal(await countOf(JUMP), 12);
});

test("a counter that starts empty can be set to a real zero", async () => {
  await open("", PHONE);
  const name = "Nobody tapped it and no answer is wanted", place = example("counter", name), shown = place.locator("output");
  assert.deepEqual([await countOf(name), await shown.innerText()], [null, "–"]);
  await tap(button("Set to 0, Passes", place));
  assert.deepEqual([await countOf(name), await shown.innerText()], [0, "0"]);
});

test("one more never makes a count smaller, also when an old report holds more than the highest value", async () => {
  const page = await openForm("every", { q_counter_big_count: 70, q_counter_small_count: 70 });
  await tap(button("Big count, add one"));
  assert.equal(await page.locator(".big-key-hint").first().innerText(), "Must be 50 or less");
  await turnPage(page, "Next: Small");
  await tap(button("One more, Small count"));
  const seen = await stored();
  assert.deepEqual([seen.q_counter_big_count, seen.q_counter_small_count], [70, 70]);
  await tap(button("One less, Small count"));
  assert.equal((await stored()).q_counter_small_count, 69);
});

/* ---------- pages that scroll ---------- */

const LOW = { width: 360, height: 560, touch: true };

test("fingers that scroll over a counter change nothing, one or two", async () => {
  await open("", LOW);
  for (const names of [[MORE], [FIVE], [LESS], [MORE, FIVE]]) {
    assert.ok((await scrollFrom(...names.map(press))) > 60, "the page moved");
    assert.equal(await countOf(JUMP), 12, names.join(" and "));
  }
});

test("a counter that was only scrolled over still counts as not tapped", async () => {
  const page = await openForm("every", {}, LOW);
  await turnPage(page, "Next: Small");
  const isUntapped = async () => (await page.locator(".screen").getAttribute("data-untapped"))!.includes("q_counter_small_count");
  assert.ok((await scrollFrom(button("One more, Small count"))) > 60, "the page moved");
  assert.ok(await isUntapped());
  await tap(button("One more, Small count"));
  assert.ok(!(await isUntapped()));
});

test("a finger that scrolls over the check before saving changes nothing", async () => {
  const page = await openForm("eight", {}, LOW);
  await turnPage(page, "Next: Finish");
  const fouls = page.locator(".row", { hasText: "Fouls" });
  assert.ok((await scrollFrom(button("One more, Fouls", fouls))) > 60, "the page moved");
  assert.deepEqual([await fouls.innerText(), await fouls.getByRole("textbox").inputValue()], ["Fouls\nNot tapped", "0"]);
});
