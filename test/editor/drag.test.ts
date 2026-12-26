// Dragging on the canvas of the editor, with a real mouse and a real finger.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { placeAt } from "../../src/app/editor/drag.ts";
import { begin, change, draftOf, fillPanel, inSight, itemOn, itemsOn, LAPTOP, PHONE, saved, turnTo } from "../help/screens/canvas.ts";
import { fingersOn, middleOf, scrollFrom } from "../help/hands.ts";
import { lookNow } from "../help/screens/draft.ts";
import { button, setup } from "../help/screens/setup.ts";

/* ---------- where an item goes ---------- */

test("an item takes the place that is nearest to where it floats, and leaves no holes", () => {
  const half = { width: 180, height: 70 }, full = { width: 368, height: 70 }, tall = { width: 368, height: 300 };
  /** The places that the item with this number takes when it floats at each of these points, counted from the corner of the page. */
  const places = (sizes: (typeof half)[], from: number, ...points: [left: number, top: number][]) =>
    points.map(([left, top]) => placeAt(sizes, from, { left, top }, 368));
  assert.deepEqual(places([half, half, half, half], 0, [0, 0], [188, 0], [0, 78], [188, 78]), [0, 1, 2, 3], "to each of four corners");
  assert.deepEqual(places([half, half, full], 2, [0, 0], [40, 60]), [0, 2], "a wide one goes above two, and never between them");
  assert.deepEqual(places([half, full, half], 0, [188, 78]), [2], "beside one that stands alone");
  assert.deepEqual(places([full, tall, full], 0, [0, 140], [0, 170]), [0, 1], "past a tall one as soon as the place behind it is nearer");
  assert.deepEqual(places([full, tall, full], 1, [0, 30], [0, 120]), [0, 2], "a tall one goes past a low one quickly");
  assert.deepEqual(places([full, full], 0, [0, -500], [0, 5000]), [0, 1], "far above it is the first, and far below the last");
});

/* ---------- on the screen ---------- */

const here = setup();
after(() => assert.deepEqual(here.problems, []));

/** The team page as the first version has it: two tiles side by side, a wide one, two side by side again, and three wide ones. */
const TILES = [
  "Teleop cycles", "Auto cycles", "Teleop cycles by match", "Driver rank", "Broke down?", "What scouts wrote", "Everything else", "Photos",
];

/** The mouse goes down on one item and moves to a place in another one, given as shares of its width and height. It is not let go yet. */
async function carry(page: Page, from: Locator, to: Locator, [across, down]: [number, number]): Promise<void> {
  const start = await middleOf(from), box = (await to.boundingBox())!;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * across, box.y + box.height * down, { steps: 10 });
  await page.waitForTimeout(250); // until the others have made room
}
/** The items as they stand on the screen, row by row. While one is dragged, nothing else knows of their new places. */
const rowsOn = (page: Page): Promise<string[]> => page.locator(".canvas .cell").evaluateAll(all => {
  const rows = new Map<number, [left: number, name: string][]>();
  for (const one of all as HTMLElement[]) {
    const name = one.querySelector(".hit")!.getAttribute("aria-label")!.replace(/^Edit (.*), .*?$/, "$1");
    rows.set(one.offsetTop, [...(rows.get(one.offsetTop) ?? []), [one.offsetLeft, name]]);
  }
  return [...rows].sort(([a], [b]) => a - b).map(([, row]) => row.sort(([a], [b]) => a - b).map(([, name]) => name).join(" + "));
});

test("one drag with the mouse is one change, and the item is picked after it", async () => {
  const page = await begin(here, "team");
  await carry(page, itemOn(page, "What scouts wrote"), itemOn(page, "Driver rank"), [0.5, 0.2]);
  await page.mouse.up();
  await saved(page);
  assert.deepEqual(await itemsOn(page), [...TILES.slice(0, 3), "What scouts wrote", "Driver rank", "Broke down?", ...TILES.slice(6)]);
  assert.deepEqual(await draftOf(here, "team"), [{ do: "move", part: "t_e72e962e805a", home: "", after: "t_6d11dfd33204" }]);
  assert.equal(await itemOn(page, "What scouts wrote").getAttribute("aria-current"), "true");
  await page.getByText("What scouts wrote is now 4 of 8").waitFor({ state: "attached" });
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), TILES);
});

test("while an item moves the others make room, also side by side, and nothing has changed before it is dropped", async () => {
  const page = await begin(here, "team", [], { viewport: { width: 1280, height: 900 } }); // so high that it does not scroll meanwhile
  await carry(page, itemOn(page, "Auto cycles"), itemOn(page, "Broke down?"), [0.5, 0.5]);
  const moved = ["Teleop cycles", "Teleop cycles by match", "Driver rank + Auto cycles", "Broke down?"];
  assert.deepEqual((await rowsOn(page)).slice(0, 4), moved);
  const { x, y } = await middleOf(itemOn(page, "Teleop cycles").first());
  await page.mouse.move(x, y, { steps: 10 }); // back into the first row, on the other side
  await page.waitForTimeout(250);
  const rows = ["Auto cycles + Teleop cycles", "Teleop cycles by match", "Driver rank + Broke down?"];
  assert.deepEqual((await rowsOn(page)).slice(0, 3), rows);
  assert.deepEqual(await draftOf(here, "team"), []);
  assert.deepEqual(await itemsOn(page), TILES, "the page itself is as it was");
  await page.mouse.up();
  await saved(page);
  assert.deepEqual((await itemsOn(page)).slice(0, 2), ["Auto cycles", "Teleop cycles"]);
  assert.deepEqual((await rowsOn(page)).slice(0, 3), rows, "after the change it is the same picture");
});

test("only the item that moves has a frame and tools, and it is picked wherever the mouse is let go", async () => {
  const page = await begin(here, "team"), tools = page.locator(".tools");
  await itemOn(page, "Everything else").click();
  await carry(page, itemOn(page, "Driver rank"), itemOn(page, "Broke down?"), [1.4, 0.5]); // beside the canvas
  assert.equal(await tools.isVisible(), false);
  // Chrome sends the click after a drag to the item. Other browsers send it to what lies below the mouse by then, as it is done here.
  await page.evaluate(() => {
    const click = new MouseEvent("click", { bubbles: true, detail: 1 });
    addEventListener("pointerup", () => document.querySelector(".canvas")!.dispatchEvent(click), { once: true });
    addEventListener("click", event => { if (event.isTrusted) event.stopImmediatePropagation(); }, { capture: true });
  });
  await page.mouse.up();
  await saved(page);
  assert.deepEqual((await itemsOn(page)).slice(3, 5), ["Broke down?", "Driver rank"]);
  assert.equal(await itemOn(page, "Driver rank").getAttribute("aria-current"), "true");
  assert.equal(await tools.isVisible(), true);
});

test("the item stays where it is held, also while the canvas scrolls at its end", async () => {
  const page = await begin(here, "team", [], { viewport: { width: 1280, height: 480 } });
  const photos = itemOn(page, "Photos"), start = await middleOf(photos), top = (await page.locator(".canvas").boundingBox())!.y;
  assert.ok(await page.locator(".canvas").evaluate(box => box.scrollTop) > 200, "the last tile is far down");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x, top + 20, { steps: 10 });
  await page.waitForFunction(() => document.querySelector(".canvas")!.scrollTop === 0); // it scrolls by itself while the pointer rests
  const now = (await photos.boundingBox())!;
  assert.ok(Math.abs(now.x + now.width / 2 - start.x) < 3 && Math.abs(now.y + now.height / 2 - top - 20) < 3, JSON.stringify(now));
  await page.mouse.up();
  await saved(page);
  assert.equal((await itemsOn(page))[0], "Photos");
});

test("Escape takes the item back to its place, and a hand that trembles only picks", async () => {
  const page = await begin(here, "team");
  await carry(page, itemOn(page, "Photos"), itemOn(page, "What scouts wrote"), [0.5, 0.1]);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(250);
  const before = ["Teleop cycles + Auto cycles", "Teleop cycles by match", "Driver rank + Broke down?", ...TILES.slice(5)];
  assert.deepEqual(await rowsOn(page), before);
  const { x, y } = await middleOf(itemOn(page, "Driver rank"));
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 4, y + 4);
  await page.mouse.up();
  assert.equal(await itemOn(page, "Driver rank").getAttribute("aria-current"), "true");
  assert.deepEqual(await draftOf(here, "team"), []);
  assert.equal(await page.locator("[data-dragged], .cell[style*=order], .cell[style*=translate]").count(), 0, "nothing of it stays behind");
});

test("for people who have asked for less motion nothing slides", async () => {
  const page = await begin(here, "team", [], { ...LAPTOP, reducedMotion: "reduce" });
  const slides = await page.evaluateHandle(() => {
    const slides: Element[] = [], real = Element.prototype.animate;
    Element.prototype.animate = function (...how) {
      slides.push(this);
      return real.apply(this, how);
    };
    return slides;
  });
  await carry(page, itemOn(page, "Photos"), itemOn(page, "What scouts wrote"), [0.5, 0.1]);
  await page.mouse.up();
  await saved(page);
  assert.equal((await itemsOn(page))[5], "Photos");
  assert.equal(await slides.evaluate(slides => slides.length), 0);
});

test("big buttons can be dragged too", async () => {
  const page = await begin(here, "match");
  await carry(page, itemOn(page, "Broke down?"), itemOn(page, "Auto cycles"), [0.5, 0.3]);
  await page.mouse.up();
  await saved(page);
  assert.deepEqual(await itemsOn(page), ["Broke down?", "Auto cycles", "Teleop cycles"]);
  await turnTo(page, "Finish");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
});

test("what somebody else changes while an item is dragged stays, and the drag goes on as long as the item is there", async () => {
  const page = await begin(here, "team"), [comments, rest, photos] = ["t_e72e962e805a", "t_1de1814efaaa", "t_24d55fe06b3e"];
  await carry(page, itemOn(page, "Driver rank"), itemOn(page, "Teleop cycles").first(), [0.5, 0.5]);
  await change(here, "team", [{ do: "remove", part: rest }, { do: "set", part: comments, key: "label", to: "Words" }], "Priya");
  await lookNow(page);
  await itemOn(page, "Words").waitFor();
  await page.mouse.up();
  await saved(page);
  const now = ["Driver rank", "Teleop cycles", "Auto cycles", "Teleop cycles by match", "Broke down?", "Words", "Photos"];
  assert.deepEqual(await itemsOn(page), now);

  await carry(page, itemOn(page, "Words"), itemOn(page, "Broke down?"), [0.5, 0.1]);
  await change(here, "team", [{ do: "remove", part: comments }], "Priya");
  await lookNow(page);
  await itemOn(page, "Words").waitFor({ state: "detached" });
  await page.mouse.up();
  await page.waitForTimeout(250);
  assert.deepEqual(await itemsOn(page), now.filter(name => name !== "Words"));
  assert.equal(await page.locator("[data-dragged], .cell[style*=order]").count(), 0);

  await carry(page, itemOn(page, "Photos"), itemOn(page, "Broke down?"), [0.5, 0.1]);
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; }); // the mouse is let go before the next frame could see it
  await change(here, "team", [{ do: "remove", part: photos }], "Priya");
  await lookNow(page);
  await itemOn(page, "Photos").waitFor({ state: "detached" });
  await page.mouse.up();
  assert.deepEqual(await itemsOn(page), now.slice(0, 5));
});

/* ---------- with a finger ---------- */

/** A finger on the handle of the picked item, that moves up or down in eight steps and stays there. y: how far down it begins. */
async function takeHandle(page: Page, far: (y: number) => number) {
  const { x, y } = await middleOf(page.locator(".grip")), finger = await fingersOn(page);
  await finger.down({ x, y });
  for (let step = 1; step <= 8; step++) await finger.move({ x, y: y + (far(y) * step) / 8 });
  return finger;
}

test("a finger drags an item by its handle, over the whole screen, and everywhere else it scrolls", async () => {
  const page = await begin(here, "team", [], { ...PHONE, viewport: { width: 390, height: 600 } }), panel = page.locator(".panel");
  const drags = await page.evaluateHandle(() => {
    const drags: unknown[] = [], options = { subtree: true, attributeFilter: ["data-dragged"] };
    new MutationObserver(all => { drags.push(...all); }).observe(document.querySelector(".canvas")!, options);
    return drags;
  });
  assert.ok(await scrollFrom(itemOn(page, "Teleop cycles").first()) > 100, "a finger on an item scrolls");
  assert.equal(await drags.evaluate(all => all.length), 0, "and not even for a moment does it drag");
  await page.locator(".canvas").evaluate(box => { box.scrollTop = 0; });

  await itemOn(page, "Driver rank").tap();
  const finger = await takeHandle(page, y => 20 - y); // up to the edge
  assert.equal(await panel.isVisible(), false, "the panel makes room as long as the finger is down");
  await page.waitForFunction(() => document.querySelector(".canvas")!.scrollTop === 0);
  await page.waitForTimeout(250);
  assert.equal((await rowsOn(page))[0], "Driver rank + Teleop cycles");
  await finger.up();
  await saved(page);
  assert.deepEqual((await itemsOn(page)).slice(0, 4), ["Driver rank", "Teleop cycles", "Auto cycles", "Teleop cycles by match"]);
  assert.equal(await panel.isVisible(), true);
});

test("an item that is dropped where the panel comes back stands above it", async () => {
  const page = await begin(here, "match", [], { ...PHONE, viewport: { width: 390, height: 600 } });
  await turnTo(page, "Finish");
  await itemOn(page, "Driver rank").tap();
  await fillPanel(page);
  const finger = await takeHandle(page, () => 90); // just far enough to change places with the next one, which is much higher than that
  await finger.up();
  await saved(page);
  assert.deepEqual(await itemsOn(page), ["Defense rank", "Driver rank", "Comments"]);
  await inSight(page, ".hit[aria-current]");
});
