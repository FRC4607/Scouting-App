// Everything works by keyboard and with a screen reader, on every screen and in every sheet.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { join, press, settled, shows, watch } from "../help/screens/scout.ts";
import { LAPTOP, stage } from "../help/screens/stage.ts";
import { tour } from "../help/screens/tour.ts";
import { spokenOn } from "../help/speech.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

test("a screen reader finds one title on every screen, a title on every sheet, and a name for everything that can be pressed", async () => {
  const page = await here.phone(), faults: string[] = [];
  await tour(here, page, "Reader", async screen => {
    const spoken = await spokenOn(page), sheet = await page.locator("dialog[open]").count();
    const titles = spoken.filter(part => part.role === "heading" && (sheet ? part.states.level === 2 : part.states.level === 1));
    if (titles.length !== 1 || !titles[0]!.name) faults.push(screen + ": " + titles.length + " titles");
    const pressed = spoken.filter(part => ["button", "link", "textbox", "combobox", "switch"].includes(part.role));
    for (const { role, name } of pressed) if (!name.trim()) faults.push(screen + ": a " + role + " without a name");
    if (sheet && !spoken.some(part => part.role === "dialog" && part.name)) faults.push(screen + ": the sheet has no name");
  });
  assert.deepEqual(faults, []);
  await page.context().close();
});

/** Presses Tab until it comes around. Gives everything it could not reach, and everything that did not show that it was reached. */
async function unreachable(page: Page): Promise<string[]> {
  await settled(page);
  const names = await page.evaluate(() => {
    const place = document.querySelector("dialog[open]") ?? document.body;
    const all = [...place.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")]
      .filter(element => element.checkVisibility());
    all.forEach((element, n) => { element.dataset.stop = String(n); }); // so that it is known again below
    return all.map(element => element.getAttribute("aria-label") ?? element.getAttribute("name") ?? element.textContent!.trim());
  });
  const reached = new Set<number>(), faults: string[] = [];
  for (let n = 0; n < names.length * 2 + 4 && reached.size < names.length; n++) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate(() => {
      const element = document.activeElement as HTMLElement, frame = element.closest(".field, label") ?? element;
      const styles = [element, frame].map(one => getComputedStyle(one));
      const isShown = styles.some(style => style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 3);
      return { stop: element.dataset.stop, isShown };
    });
    if (at.stop === undefined) continue;
    reached.add(Number(at.stop));
    if (!at.isShown) faults.push(names[Number(at.stop)] + " does not show that it is reached");
  }
  return [...faults, ...names.filter((_, n) => !reached.has(n)).map(name => name + " is not reached")];
}

test("the Tab key reaches everything and always shows where it is", async () => {
  const page = await here.phone(LAPTOP);
  await join(page, here.url, "Keys");
  assert.deepEqual(await unreachable(page), []);
  await watch(page, "Red 2");
  await press(page, "Different match or robot");
  assert.deepEqual(await unreachable(page), [], "in a sheet");
  await page.keyboard.press("Escape");
  await press(page, "Pits");
  assert.deepEqual(await unreachable(page), [], "in the pits");
  await press(page, "My reports");
  await press(page, "Change name");
  assert.deepEqual(await unreachable(page), [], "in My reports");
  await page.context().close();
});

test("a whole match goes by keyboard alone", async () => {
  const page = await here.phone(LAPTOP);
  await join(page, here.url, "Keysonly");
  const go = async (name: string | RegExp, key = "Enter") => {
    await settled(page);
    const place = page.getByRole("button", { name }).or(page.getByRole("link", { name })).first();
    for (let n = 0; n < 60; n++) {
      if (await place.evaluate(element => element === document.activeElement)) return page.keyboard.press(key);
      await page.keyboard.press("Tab");
    }
    throw new Error("Tab does not lead to " + name);
  };
  await go(/^Red 2/);
  await go(/^No, I am/);
  await go(/^Q9 /);
  await shows(page, ".rests > .bumper", /Q9 Red 2/);
  for (let n = 0; n < 3; n++) await go("Teleop cycles, add one", "Space");
  await go(/^Undo/);
  await shows(page, ".undo small", "Teleop cycles 2");
  await go("Next: Finish");
  await go(/^4, Driver rank/);
  await go("Save report");
  await shows(page, ".said", "Saved on this phone.");
  await page.context().close();
});
