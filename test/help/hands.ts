// Fingers and keys for tests, one step at a time. Chrome turns them into the same events that a phone sends.
import type { Locator, Page } from "playwright-core";

interface Point {
  x: number;
  y: number;
}
export async function middleOf(place: Locator): Promise<Point> {
  await place.scrollIntoViewIfNeeded();
  const box = (await place.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function fingersOn(page: Page) {
  const chrome = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Point[]) =>
    chrome.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, id) => ({ ...point, id })) });
  return {
    down: (...points: Point[]) => send("touchStart", points),
    move: (...points: Point[]) => send("touchMove", points),
    up: () => send("touchEnd", []),
  };
}

/** Taps like a finger: on a place on the glass, without asking whether the button there is off. */
export async function tap(place: Locator): Promise<void> {
  const { x, y } = await middleOf(place);
  await place.page().touchscreen.tap(x, y);
}

/**
 * A tap, and a second one 120 ms later at the same place, or on the button with these words that has come up meanwhile.
 * The page makes the second one itself. A busy computer can need a second to send it, and then it would be no double tap any more.
 */
export async function doubleTap(place: Locator, then = ""): Promise<void> {
  const second = await place.page().evaluateHandle(({ x, y, then }) => ({
    done: new Promise<void>((ok, no) => addEventListener("click", () => setTimeout(() => {
      const buttons = [...document.querySelectorAll("button")];
      const hit = then ? buttons.find(button => button.textContent.trim() === then) : document.elementFromPoint(x, y);
      if (!hit) return no(new Error("There is nothing to tap a second time " + then));
      const how = { bubbles: true, cancelable: true, isPrimary: true, pointerType: "touch", clientX: x, clientY: y };
      for (const type of ["pointerdown", "pointerup", "click"]) hit.dispatchEvent(new PointerEvent(type, { ...how, detail: type === "click" ? 1 : 0 }));
      ok();
    }, 120), { once: true, capture: true })),
  }), { ...(await middleOf(place)), then });
  await place.click();
  await second.evaluate(({ done }) => done);
}

/** What Chrome sends when a screen reader or voice control presses a button, as recorded on Windows: a mouse that is not there. */
export const pressByVoice = (place: Locator): Promise<void> => place.evaluate(button => {
  const how = { bubbles: true, cancelable: true, isPrimary: true, pointerType: "mouse", pointerId: 1 };
  for (const [type, detail] of [["pointerdown", 0], ["pointerup", 0], ["click", 1]] as const)
    button.dispatchEvent(new PointerEvent(type, { ...how, detail }));
});

/** Longer than the time in which a second tap on an answer counts as an echo of the first. */
export const breathe = (page: Page): Promise<void> => page.waitForTimeout(450);

/** Puts fingers on these places, moves the page with them and gives back how many px it went. */
export async function scrollFrom(...places: Locator[]): Promise<number> {
  const first = places[0]!, starts: Point[] = [];
  for (const place of places) starts.push(await middleOf(place));
  const finger = await fingersOn(first.page());
  for (let n = 1; n <= starts.length; n++) await finger.down(...starts.slice(0, n));
  for (let step = 1; step <= 12; step++) await finger.move(...starts.map(({ x, y }) => ({ x, y: y - step * 15 })));
  await first.page().waitForTimeout(100);
  await finger.up();
  await first.page().waitForTimeout(300);
  const box = (await first.boundingBox())!;
  return starts[0]!.y - (box.y + box.height / 2);
}

/** Holds a key down. Chrome gets the second to seventh as a key that repeats. */
export async function hold(place: Locator, key: string): Promise<void> {
  const { keyboard } = place.page();
  await place.focus();
  for (let n = 0; n < 7; n++) await keyboard.down(key);
  await keyboard.up(key);
}
