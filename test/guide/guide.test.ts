// The guide: its words are those of the screens, everybody can read it, also without signal, and all of it comes out of the printer.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { DAYS, PLACES, TROUBLE } from "../../src/app/guide/words.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow } from "../help/screens/event.ts";
import { open, press, title } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

/* ---------- its words ---------- */

const texts = [...Object.values(DAYS).flat(), ...Object.values(TROUBLE)];
const marked = (pattern: RegExp) => [...new Set(texts.flatMap(text => [...text.matchAll(pattern)].map(([, words]) => words!)))];

test("every button and every title in bold stands somewhere in the app exactly like that", () => {
  const files = ["src/app", "src/server/start"].flatMap(folder => readdirSync(folder, { recursive: true, encoding: "utf8" }).map(name => folder + "/" + name));
  const app = files.filter(name => /\.(vue|ts|json)$/.test(name) && !name.includes("guide")).map(name => readFileSync(name, "utf8")).join("\n");
  const isThere = (words: string) => new RegExp('(^|[>"])\\s*' + RegExp.escape(words) + '\\s*([<"]|$)', "m").test(app);
  const names = marked(/\*(.+?)\*/g);
  assert.ok(names.length > 20, names.join());
  assert.deepEqual(names.filter(name => !isThere(name)), []);
});

test("where a sentence says see, the guide has a part or a question with exactly this title", () => {
  const titles = [...Object.keys(DAYS), ...Object.keys(TROUBLE)], named = marked(/\bsee ([A-Z].+?)\./g);
  assert.ok(named.length > 1, named.join());
  assert.deepEqual(named.filter(title => !titles.includes(title)), []);
});

test("every place leads to the part of Setup or to the screen with this name", async () => {
  assert.deepEqual(marked(/\[(.+?)\]/g).toSorted(), Object.keys(PLACES).toSorted());
  const page = await here.admin();
  const names = await page.evaluate(places => places.map(place => {
    const [path, part] = place.split("#"), element = document.querySelector(part ? "#" + part : ".bar a[href='" + path + "'] span");
    return (part ? "Setup, " : "") + element?.textContent;
  }), Object.values(PLACES));
  assert.deepEqual(names, Object.keys(PLACES));
  await page.context().close();
});

/* ---------- on the screen ---------- */

test("an admin comes from Setup to the guide without signal, goes to a part of it, opens a question and follows a link", async () => {
  const page = await here.admin(), part = page.locator("section", { hasText: "When something is wrong" });
  await page.context().setOffline(true);
  await press(page, "Guide: an event, day by day");
  await title(page, "An event, day by day");
  await press(page, "When something is wrong");
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "When something is wrong", "the keyboard goes on from there");
  const { top } = await part.evaluate(part => part.getBoundingClientRect());
  assert.ok(top >= 0 && top < 844, String(top));
  const answer = part.getByText("Somebody has begun a report");
  assert.equal(await answer.isVisible(), false);
  await part.getByText("1 not finished", { exact: true }).click();
  await answer.getByRole("link", { name: "My reports" }).click();
  await title(page, "My reports");
  await page.context().close();
});

const openAll = () => { for (const one of document.querySelectorAll("details")) one.open = true; };
/** Links that are not hit in the middle of their words, because the room for a finger around another one lies over them. */
const covered = (page: Page) => page.locator(".guide :is(li, p) a").evaluateAll(all => all.filter(link => {
  link.scrollIntoView({ block: "center" });
  const { paddingTop, paddingBottom } = getComputedStyle(link), up = (parseFloat(paddingBottom) - parseFloat(paddingTop)) / 2;
  return [...link.getClientRects()].some(({ left, right, top, bottom }) => document.elementFromPoint((left + right) / 2, (top + bottom) / 2 - up) !== link);
}).map(link => link.textContent));

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " it can be read and pressed from 320 to 1280 px and with large text, and on paper it is black on white", async () => {
    await publishNow(here, "look", () => look);
    const page = await here.admin();
    await open(page, here.url + "/guide");
    await page.evaluate(openAll);
    for (const [width, height] of [[320, 568], [360, 740], [390, 844], [768, 1024], [1280, 720]] as const)
      for (const text of ["100%", "200%"]) {
        await resize(page, width, height, text);
        assert.deepEqual([...(await faultsOn(page)), ...(await covered(page))], [], [name, width, text].join(" "));
      }
    await page.emulateMedia({ media: "print" });
    const colors = await page.locator(".guide :is(h2, li, summary, p, a)").evaluateAll(all => all.map(one => getComputedStyle(one).color));
    assert.deepEqual([...new Set(colors)], ["rgb(0, 0, 0)"]);
    await page.context().close();
  });

test("everything comes out of the printer, also the answers to questions that are closed, and on three pages at most", async () => {
  const page = await here.admin({ viewport: { width: 1280, height: 720 } });
  await open(page, here.url + "/guide");
  const chrome = await page.context().newCDPSession(page);
  const { data } = await chrome.send("Page.printToPDF", { preferCSSPageSize: true, displayHeaderFooter: true });
  const pageCount = (Buffer.from(data, "base64").toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
  assert.ok(pageCount > 0 && pageCount <= 3, String(pageCount));
  await page.emulateMedia({ media: "print" });
  const { hidden, shown } = await page.evaluate(() => {
    const isShown = (one: Element) => one.checkVisibility({ visibilityProperty: true }) && one.getBoundingClientRect().height > 0;
    const all = [...document.querySelectorAll(".guide :is(li, p)")];
    return { hidden: all.filter(one => !isShown(one)).map(one => one.textContent), shown: [...document.querySelectorAll("nav, button")].filter(isShown).length };
  });
  assert.deepEqual([hidden, shown], [[], 0]);
  await page.context().close();
});
