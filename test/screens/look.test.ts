// Every screen in every size and every look: big enough, readable, nothing cut off, nothing sideways.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { faultsOn } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow, withEvent } from "../help/screens/event.ts";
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
