// Every screen in every size and every look: big enough, readable, nothing cut off, nothing sideways.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow, withEvent } from "../help/screens/event.ts";
import { begin, countAndSave, open, press, tap, TELEOP, undo } from "../help/screens/scout.ts";
import { PHONE, stage } from "../help/screens/stage.ts";
import { tour } from "../help/screens/tour.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

const SIZES = [[320, 568], [390, 844], [768, 1024], [1280, 720]] as const;
let phones = 0;

/** The whole bumper is a button, a clear one that hides nothing. */
const isTheBumper = (what: string) => /is covered by the button Change (match|team)/.test(what);

/** Names may end in three dots. A team number may not, because half a number is another team. */
const cutNumbers = (page: Page) => page.evaluate(() => {
  const isCut = (element: HTMLElement) =>
    element.checkVisibility() && getComputedStyle(element).overflowX !== "visible" && element.scrollWidth > element.clientWidth + 1;
  const isNumber = (element: HTMLElement) => /^\d{4}/.test(element.textContent!.trim()) && !element.querySelector("*");
  const all = [...document.querySelectorAll<HTMLElement>("body *")].filter(element => isNumber(element) && isCut(element));
  return all.map(element => ({ what: "is a number that is cut", where: element.textContent!.trim() }));
});

/** All faults of all screens, each with the place where it was. */
async function faultsAt(width: number, height: number, name: string): Promise<string[]> {
  const touch = width < 700, all: string[] = [];
  const page = await here.phone({ ...PHONE, viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await tour(here, page, name, async screen => {
    const faults = [...(await faultsOn(page)).filter(fault => !isTheBumper(fault.what)), ...(await cutNumbers(page))];
    for (const { what, where } of faults) all.push(width + " px, " + screen + ": " + where + " " + what);
  });
  await page.context().close();
  return all;
}

for (const [name, look] of Object.entries(looks))
  test("every screen is readable and big enough in the look " + name + ", from the smallest phone to a laptop", async () => {
    await publishNow(here, "look", () => look);
    const all = await Promise.all(SIZES.map(([width, height]) => faultsAt(width, height, "Looker" + ++phones)));
    assert.deepEqual(all.flat(), []);
  });

test("with letters twice as large everything is still inside the screen, and every number is whole", async () => {
  await publishNow(here, "look", () => looks.dunes);
  const page = await here.phone(), faults: string[] = [];
  await page.addInitScript(() => addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }));
  await tour(here, page, "Largeletters", async screen => {
    const all = [...(await faultsOn(page)), ...(await cutNumbers(page))].filter(({ what, where }) =>
      /cut|sticks out|sideways|out of sight/.test(what) && !where.startsWith("input")); // what is typed may be longer than its box
    for (const { what, where } of all) faults.push(screen + ": " + where + " " + what);
  });
  assert.deepEqual(faults, []);
  await page.context().close();
});

test("on the smallest phone matches to pick from, and a skipped one, stay inside the screen with letters twice as large", async () => {
  await publishNow(here, "look", () => looks.dunes);
  // Another robot than in the tests below. They would read that somebody has reported theirs already.
  const { page, end } = await begin(here, { seat: "Red 1", more: { ...PHONE, viewport: { width: 320, height: 568 } } });
  const outside = async () => (await faultsOn(page)).filter(({ what }) => /cut|sticks out|sideways/.test(what));
  /** Wider than its own line. Whether that reaches the edge of the screen depends on the hour, because 10:17 PM is longer than 1:17 PM. */
  const tooWide = () => page.locator(".likely, .line").evaluateAll(lines =>
    lines.filter(line => line.scrollWidth > line.clientWidth).map(line => line.textContent));
  await page.getByText("Which match is next?").waitFor();
  await resize(page, 320, 568, "200%");
  assert.deepEqual([await tooWide(), await outside()], [[], []]);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await press(page, /^Skip/);
  await page.getByText("is skipped.").waitFor();
  assert.deepEqual([await tooWide(), await outside()], [[], []]);
  await press(page, "Different match or robot");
  await page.selectOption("[name=match]", (await page.locator("[name=match] option").last().getAttribute("value"))!);
  await page.fill("[name=team]", "10231B");
  await press(page, /^Start Q\d\d, Red 1, 10231B/);
  await countAndSave(page, 1);
  await open(page, here.url + "/mine");
  await resize(page, 320, 568, "200%");
  await page.getByText("10231B").waitFor();
  assert.deepEqual([await cutNumbers(page), await outside()], [[], []], "in My reports");
  await end();
});

/* ---------- low windows ---------- */

/** Whether the whole of it can be seen at once, when somebody has scrolled there or without that. */
const isWhole = (place: Locator, scrolls = true) => place.evaluate((element, scrolls) => {
  if (scrolls) element.scrollIntoView({ block: "center" });
  const { left, top, right, bottom } = element.getBoundingClientRect();
  return [[left + 4, top + 4], [right - 4, bottom - 4]].every(([x, y]) => element.contains(document.elementFromPoint(x!, y!)));
}, scrolls);

test("shown four times as large, header and bar scroll away, so whole questions and lines of a table can be seen", async () => {
  await publishNow(here, "look", () => looks.dunes);
  const { page, end } = await begin(here, { more: { viewport: { width: 320, height: 180 } } }); // 1280 by 720 px
  const places = { "/": ".likely", "/pits": "li button", "/results": "tbody th", "/results/team/9974": ".stat", "/mine": ".who" };
  for (const [address, place] of Object.entries(places)) {
    await open(page, here.url + address);
    assert.ok(await isWhole(page.locator(place).first()), address);
  }
  await press(page, "Scout");
  await press(page, /^Q9 /);
  for (const button of await page.locator(".big-key").all()) assert.ok(await isWhole(button), "a big button");
  await tap(page, TELEOP, 2);
  await undo(page, "Teleop cycles 2");
  await press(page, "Next: Finish");
  assert.ok(await isWhole(page.locator(".check h3"), false), "the next page begins at its top");
  assert.ok(await isWhole(page.locator(".question").first()), "a question");
  await press(page, "Save report");
  assert.ok(await isWhole(page.locator(".said"), false), "what was said stays in sight");
  await end();
});

test("on a phone that lies on its side in a browser, all big buttons are in sight and nothing scrolls below two thumbs", async () => {
  const { page, end } = await begin(here, { more: { ...PHONE, viewport: { width: 640, height: 280 } } });
  await press(page, /^Q9 /);
  for (const button of await page.locator(".big-key").all()) assert.ok(await isWhole(button, false));
  assert.equal(await page.locator(".screen").evaluate(screen => screen.scrollHeight - screen.clientHeight), 0);
  await end();
});

test("the longest names and numbers fit on the smallest phone and on a laptop", async () => {
  await publishNow(here, "look", () => ({ ...looks.sunlight, app: "Upper Mississippi River Valley Scouting" }));
  const numbers = ["10231A", "10232B", "10233C", "10234D", "10235E", "10236F"], now = Math.floor(Date.now() / 1000);
  const teams = numbers.map(number => ({ number, name: "The Bolt Brigade of the Upper Mississippi River Valley " + number }));
  const matches = Array.from({ length: 12 }, (_, n) => ({
    key: n < 11 ? "sf" + (n + 1) + "m2" : "f1m2", time: now + (n - 4) * 480, red: numbers.slice(0, 3), blue: numbers.slice(3),
  }));
  await withEvent(here, { name: "Greater Upper Mississippi River Valley District Championship", teams, matches }, async () => {
    const all = await Promise.all([faultsAt(320, 568, "Christopher-James the Third"), faultsAt(1280, 720, "Christopher-James")]);
    assert.deepEqual(all.flat(), []);
  });
});
