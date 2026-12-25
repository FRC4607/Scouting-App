// In the editor every question lies below a handle: only the handle can be reached, and the page still scrolls.
import assert from "node:assert/strict";
import { test } from "node:test";
import { scrollFrom } from "../help/hands.ts";
import { LAPTOP, PHONE, useGallery } from "../help/widgets/stage.ts";

const { open, example } = useGallery();

test("below the handles nothing can be reached with the keyboard, also in a widget that draws two things side by side", async () => {
  const page = await open("", LAPTOP);
  for (const [section, name] of [["over", "Handles over a page"], ["big", "Handles over big buttons"]] as const) {
    const place = example(section, name), handles = place.getByRole("button", { name: /^Pick / }), wanted = await handles.count();
    await handles.first().focus();
    const seen: string[] = [];
    for (let n = 0; n < wanted; n++) {
      seen.push(await page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.tagName));
      await page.keyboard.press("Tab");
    }
    assert.deepEqual(seen, await handles.evaluateAll(all => all.map(handle => handle.getAttribute("aria-label"))), name);
    const reachable = await place.locator(".cell :is(button, input, select, textarea):not(.handle)").evaluateAll(all => all.filter(element => !element.closest("[inert]")).length);
    assert.equal(reachable, 0, "a screen reader hears only the handles");
    await handles.last().click();
    assert.equal(await place.getAttribute("data-picked"), (await place.locator(".cell").last().getAttribute("data-question")));
  }
});

test("in the editor the tools above the first row are not cut off, and a finger scrolls a page with big buttons", async () => {
  const page = await open("", PHONE), place = example("big", "Handles over big buttons"), tools = place.locator(".tools");
  await page.addStyleTag({ content: "body { padding-bottom: 100vh !important }" }); // it is the last example, and there would be nowhere to scroll to
  await tools.scrollIntoViewIfNeeded();
  const isWhole = await tools.evaluate(element => {
    const { left, right, top, bottom } = element.getBoundingClientRect(), at = (y: number) => document.elementFromPoint((left + right) / 2, y);
    return at(top + 1) === element && at(bottom - 1) === element;
  });
  assert.ok(isWhole);
  assert.ok(await scrollFrom(place.getByRole("button", { name: "Pick Deliveries" })) > 100);
});
