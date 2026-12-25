// One press is one press, whatever the finger, the glove or the key does. And what a press must not do after a change of page.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator } from "playwright-core";
import { doubleTap, fingersOn, hold, middleOf, tap } from "../help/hands.ts";
import { LAPTOP, turnPage, useGallery } from "../help/widgets/stage.ts";

const { openForm, stored, button } = useGallery();

test("a second tap right after the first does not take the answer away again, because gloves tap twice", async () => {
  const page = await openForm("every"), finger = await fingersOn(page);
  const tapTwice = async (place: Locator) => {
    const point = await middleOf(place);
    await Promise.all([finger.down(point), finger.up(), finger.down(point), finger.up()]); // one right after the other, on a busy computer too
  };
  await tapTwice(button("Big yes or no"));
  await turnPage(page, "Next: Small");
  for (const name of ["Yes, Small yes or no", "4, Rating", "Left, One", "Up, Several", "1st, 9971"]) await tapTwice(button(name));
  await tapTwice(page.getByRole("switch", { name: "Incapacitated, 9972" }));
  const seen = await stored();
  assert.deepEqual(
    [seen.q_yesno_big_yes_or_no, seen.q_yesno_small_yes_or_no, seen.q_rating_rating, seen.q_choice_one, seen.q_choice_several],
    [true, true, 4, "o_left", ["o_up"]],
  );
  assert.deepEqual(seen.q_ranking_ranking, { 9971: { place: 1 }, 9972: { place: null, out: true } });
});

test("two different answers right after each other both count", async () => {
  const page = await openForm("every");
  await turnPage(page, "Next: Small");
  await page.evaluate(async () => {
    for (const name of ["Up, Several", "Down, Several", "2, Rating", "3, Rating"]) {
      document.querySelector<HTMLElement>('[aria-label="' + name + '"]')!.click();
      await Promise.resolve(); // Vue draws the new answer
    }
  });
  const seen = await stored();
  assert.deepEqual([seen.q_choice_several, seen.q_rating_rating], [["o_up", "o_down"], 3]);
});

for (const key of ["Enter", "Space"])
  test(key + " that is held down presses a button once", async () => {
    const page = await openForm("every", {}, LAPTOP);
    for (const name of ["Big count, add one", "Big yes or no"]) await hold(button(name), key);
    await turnPage(page, "Next: Small");
    for (const name of ["One more, Big count", "+5, Small count", "No, Small yes or no", "5, Strong, Rating", "Right, One"]) await hold(button(name), key);
    const seen = await stored();
    assert.deepEqual(
      [seen.q_counter_big_count, seen.q_yesno_big_yes_or_no, seen.q_counter_small_count, seen.q_yesno_small_yes_or_no, seen.q_rating_rating, seen.q_choice_one],
      [2, true, 5, false, 5, "o_right"],
    );
  });

test("Enter that is held down on Undo takes back one tap", async () => {
  const page = await openForm("every", {}, LAPTOP);
  for (let n = 0; n < 5; n++) await button("Big count, add one").click();
  await hold(page.locator(".undo"), "Enter");
  assert.equal((await stored()).q_counter_big_count, 4);
});

test("Enter that is held down in a comment still makes new lines", async () => {
  const page = await openForm("every", {}, LAPTOP);
  await turnPage(page, "Next: Small");
  await hold(page.getByRole("textbox", { name: "Text" }), "Enter");
  assert.equal((await stored()).q_text_text, "\n".repeat(7));
});

test("a double tap on Next goes on by one page only, and does not press what is there then", async () => {
  const page = await openForm("pages"), openPage = () => page.locator(".tabs [aria-current]").innerText();
  await doubleTap(button("Next: Page 2"));
  await page.waitForTimeout(600);
  assert.equal(await openPage(), "Page 2");
  await tap(button("Next: Page 3"));
  assert.equal(await openPage(), "Page 3");
});

test("after a change of page the keyboard and the screen reader stand at the top of the new page", async () => {
  const page = await openForm("match", {}, LAPTOP);
  await button("Next: Finish").press("Enter");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  assert.equal(await page.locator("h1").innerText(), "Match, Finish");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("aria-label")), "One less, Auto cycles");
});
