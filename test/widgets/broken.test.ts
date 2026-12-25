// One widget that fails must not cost a scout the whole form, and in the editor it must still be possible to take it off.
// Vue tells the place of a fault in other words in the app as it is built, so both builds are tried.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Page } from "playwright-core";
import { answersOf, changeSettings, LAPTOP, useGallery } from "../help/widgets/stage.ts";

const REPAIRED = 9;
/** The setting that no widget can draw becomes an ordinary number, or the other way round. */
const repair = (page: Page, works: boolean) => page.evaluate(([works, number]) => {
  const say = () => { if (works) return number; throw new Error("A damaged setting"); };
  Object.assign(window.damaged, { valueOf: say, toString: () => String(say()) });
}, [works, REPAIRED] as const);

for (const kind of ["development", "production"] as const) describe(kind, () => {
  const { open, example, button } = useGallery(kind);

  test("a widget that cannot be drawn says so in its place, and all others go on", async () => {
    await open("", LAPTOP);
    const place = example("broken", "Two of four");
    assert.deepEqual(await place.locator(".wrong").allInnerTexts(), ["This part cannot be shown.", "Pneumatics cannot be shown."]);
    await button("One more, Restarts", place).click();
    await button("Yes, Tips over", place).click();
    const answers = await answersOf(place);
    assert.deepEqual([answers.q_counter_restarts, answers.q_yesno_tips_over, answers.q_counter_penalties], [1, true, null]);
  });

  test("among big buttons it keeps its place too", async () => {
    await open("", LAPTOP);
    const place = example("big", "One cannot be shown"), [first, broken, last] = await place.locator(".cell").all();
    assert.equal(await broken!.innerText(), "Penalties cannot be shown.");
    const heights = await Promise.all([first!, broken!, last!].map(async cell => Math.round((await cell.boundingBox())!.height)));
    assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, heights.join());
    await button("Pickups, add one", place).click();
    assert.equal((await answersOf(place)).q_counter_pickups, 1);
  });

  test("with other settings it is drawn again, because in the editor somebody is repairing it", async () => {
    await open("", LAPTOP);
    const place = example("broken", "Two of four");
    await changeSettings(place, "q_counter_penalties", { max: 5 });
    await button("One more, Penalties", place).click();
    assert.equal((await answersOf(place)).q_counter_penalties, 1);
    assert.equal(await place.locator(".wrong").count(), 1);
  });

  test("a press that fails leaves the question where it is, and the next press counts", async () => {
    const page = await open("", LAPTOP), place = example("broken", "Two of four"), more = button("One more, Penalties", place);
    await repair(page, true);
    await page.evaluate(() => document.querySelector("#broken [data-example]")!.dispatchEvent(
      new CustomEvent("settings", { detail: { question: "q_counter_penalties", set: { max: window.damaged } } })));
    await more.click();
    await repair(page, false);
    await more.click();
    await repair(page, true);
    await more.click();
    assert.equal((await answersOf(place)).q_counter_penalties, 2);
  });
});
