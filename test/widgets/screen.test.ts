// Is everything big enough, readable and inside the screen? In every look, on every size of screen, and with large letters.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { faultsOn, resize } from "../help/measure.ts";
import { forms, looks, type FormName } from "../help/samples.ts";
import { LAPTOP, PHONE, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, button } = useGallery();
const LOOKS = Object.keys(looks);

/* ---------- sizes, colors and edges ---------- */

/** The faults of a page on these screens, with letters of the usual size and larger ones. Hex is as large as Dunes, so there only colors are new. */
async function checkOn(page: Page, look: string, screens: [width: number, height: number][], name: string) {
  for (const [width, height] of look === "hex" ? screens.slice(0, 1) : screens)
    for (const letters of look === "hex" ? ["100%"] : ["100%", "150%", "200%"]) {
      await resize(page, width, height, letters);
      assert.deepEqual(await faultsOn(page), [], [name, "at", width, "by", height, "px and", letters].join(" "));
    }
}

for (const look of LOOKS)
  test("in the look " + look + " every widget is big enough, readable and inside the screen, from 320 to 1280 px and with large letters", async () => {
    const page = await open("look=" + look, PHONE);
    await page.locator('[data-example="Refused"] [role=alert]').waitFor();
    await checkOn(page, look, [[320, 568], [360, 640], [390, 844], [768, 1024], [1280, 800]], "the gallery");
  });

for (const look of LOOKS)
  test("in the look " + look + " every page of every form is big enough, readable and inside the screen, also with large letters", async () => {
    for (const form of Object.keys(forms) as FormName[]) {
      const page = await open("look=" + look + "&form=" + form, PHONE);
      for (const [n, { title }] of forms[form].doc.pages.slice(0, 4).entries()) { // the later pages of the longest form look the same
        if (n) await turnPage(page, "Next: " + title);
        await checkOn(page, look, [[320, 568], [568, 320], [667, 375], [768, 1024]], form + ", " + title);
      }
      await page.context().close();
    }
  });

/* ---------- big buttons ---------- */

test("eight big buttons fit on a phone of 320 by 568 px in every look, each at least 44 px high, with the count in sight", async () => {
  for (const look of LOOKS)
    for (const form of ["eight", "eightlong"]) {
      const page = await open("look=" + look + "&form=" + form, { width: 320, height: 568, touch: true });
      const seen = await page.evaluate(() => {
        const body = document.querySelector(".screen-body")!;
        const isInside = (inner: Element, outer: Element) => {
          const a = inner.getBoundingClientRect(), b = outer.getBoundingClientRect();
          return a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right;
        };
        const tiles = [...document.querySelectorAll(".tile")];
        return {
          count: tiles.length,
          high: tiles.every(tile => tile.getBoundingClientRect().height >= 44),
          inSight: tiles.every(tile => isInside(tile, body) && isInside(tile.querySelector(".tile-value")!, tile)),
          scrolls: body.scrollHeight > body.clientHeight || document.documentElement.scrollHeight > innerHeight,
        };
      });
      assert.deepEqual(seen, { count: 8, high: true, inSight: true, scrolls: false }, look + " " + form);
    }
});

test("a short label on a big button is never cut, whatever the size of the letters", async () => {
  for (const look of LOOKS) {
    const page = await open("look=" + look + "&form=eight", PHONE);
    for (const [width, height] of [[320, 568], [667, 375]] as const)
      for (const letters of ["100%", "150%", "200%"]) {
        await resize(page, width, height, letters);
        const cut = await page.locator(".tile-label").evaluateAll(all => all.filter(label => label.scrollHeight > label.clientHeight + 1).map(label => label.textContent));
        assert.deepEqual(cut, [], [look, width, letters].join(" "));
      }
  }
});

test("big buttons fill the place they are given, up to the last pixel", async () => {
  for (const form of ["match", "five", "eight"] as const) {
    const page = await openForm(form);
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [768, 1024], [1280, 720]] as const) {
      await resize(page, width, height);
      const rest = await page.evaluate(() => {
        const place = document.querySelector(".screen-body")!.getBoundingClientRect();
        const tiles = [...document.querySelectorAll(".tile")].map(tile => tile.getBoundingClientRect());
        // Each one with its share of the 8 px between them, and the place without the 10 px at its edges
        const area = tiles.reduce((sum, tile) => sum + (tile.width + 8) * (tile.height + 8), 0);
        return Math.abs(area / ((place.width - 12) * (place.height - 12)) - 1);
      });
      assert.ok(rest < 0.01, form + " on " + width + " leaves " + (rest * 100).toFixed(1) + " percent");
    }
  }
});

/* ---------- widths ---------- */

/** How many stand side by side, row by row. */
async function rowsOf(cells: Locator): Promise<number[]> {
  const tops = await cells.evaluateAll(all => all.map(cell => Math.round(cell.getBoundingClientRect().top)));
  return Object.values(Object.groupBy(tops, String)).map(row => row!.length);
}

test("widths follow the form where there is room, and the widget where there is not, also after the phone was turned", async () => {
  const page = await open("", LAPTOP), cells = page.locator('[data-example^="Quarter, third"] .cell');
  const rowsAt = async (width: number, height: number) => {
    await resize(page, width, height);
    return rowsOf(cells);
  };
  assert.deepEqual(await rowsAt(1280, 800), [4, 3, 2], "four quarters, three thirds, two halves");
  assert.deepEqual(await rowsAt(768, 1024), [4, 3, 2]);
  assert.deepEqual(await rowsAt(390, 844), [2, 2, 2, 1, 1, 1], "two counters and two numbers fit, ratings need the whole width");
  assert.deepEqual(await rowsAt(320, 568), [1, 1, 1, 1, 2, 1, 1, 1]);
  assert.deepEqual(await rowsAt(568, 320), [3, 3, 2, 1]);
});

test("turning the phone lays the big buttons out again", async () => {
  const page = await openForm("eight", {}, { width: 320, height: 568, touch: true });
  assert.deepEqual(await rowsOf(page.locator(".cell")), [2, 2, 2, 2]);
  await resize(page, 568, 320);
  assert.deepEqual(await rowsOf(page.locator(".cell")), [4, 4]);
  await resize(page, 320, 568);
  assert.deepEqual(await rowsOf(page.locator(".cell")), [2, 2, 2, 2]);
});

test("the buttons of a question stand right below its words, also beside a question with three photos", async () => {
  const page = await open("", { width: 360, height: 640, touch: true });
  const gap = await page.locator('[data-question="q_photo_wiring"]').evaluate(cell =>
    cell.querySelector(".take")!.getBoundingClientRect().top - cell.querySelector(".label")!.getBoundingClientRect().bottom);
  assert.ok(gap < 30, gap + " px between Wiring and its button");
});

/* ---------- marks that must not depend on a lucky color ---------- */

test("the open page and the box with the focus show it with a mark in the color of the words, in every look", async () => {
  for (const look of LOOKS) {
    const page = await open("look=" + look + "&form=pit", LAPTOP), field = page.locator(".field").first();
    const ink = await page.evaluate(() => getComputedStyle(document.body).color);
    const markOf = (place: Locator) => place.evaluate(element => getComputedStyle(element).boxShadow);
    assert.ok((await markOf(page.locator(".tabs [aria-current]"))).includes(ink), look + ": open page");
    assert.ok(!(await markOf(field)).includes(ink), look + ": box without the focus");
    await field.locator("input").focus();
    assert.ok((await markOf(field)).includes(ink), look + ": box with the focus");
  }
});

test("what is picked stands out in the contrast themes of Windows too", async () => {
  const page = await openForm("every");
  await page.emulateMedia({ forcedColors: "active" });
  const colorOf = (place: Locator) => place.evaluate(element => getComputedStyle(element).backgroundColor);
  const isDifferent = async (a: Locator, b: Locator) => (await colorOf(a)) !== (await colorOf(b));
  assert.ok(await isDifferent(button("Big"), button("Small")), "open page");
  await turnPage(page, "Next: Small");
  const pairs = [["Yes, Small yes or no", "No, Small yes or no"], ["4, Rating", "3, Rating"], ["Left, One", "Right, One"], ["1st, 9971", "2nd, 9971"]];
  for (const [picked, other] of pairs as [string, string][]) {
    await button(picked).tap();
    assert.ok(await isDifferent(button(picked), button(other)), picked);
  }
  const out = (team: string) => page.getByRole("switch", { name: "Incapacitated, " + team });
  await out("9971").tap();
  assert.ok(await isDifferent(out("9971"), out("9972")), "switch");
});

/* ---------- the header ---------- */

test("the header says robot, match and seat in words, and the color of an alliance is the same in every look", async () => {
  const red = "rgb(196, 22, 28)", blue = "rgb(11, 92, 173)";
  for (const look of LOOKS) {
    const page = await open("look=" + look, PHONE);
    const bars = await page.locator("#bumper .bumper").evaluateAll(all =>
      all.map(bar => ({ words: (bar as HTMLElement).innerText.replace(/\s+/g, " ").trim(), color: getComputedStyle(bar).backgroundColor })));
    const ink = await page.evaluate(() => getComputedStyle(document.body).color);
    assert.deepEqual(bars, [
      { words: "Team 9980 Bolt Brigade Q14 Red 2", color: red },
      { words: "Team 9980B Schedule says 9974 The Bolt Brigade of the Upper Mississippi River Valley SF12 Blue 1", color: blue },
      { words: "Team 10234B Schedule says 10234 Bolt Brigade B SF12-2 Blue 3", color: blue },
      { words: "Team 9974 Prairie Bots Pit", color: ink },
      { words: "Team 10234 Bolt Brigade Subjective pit report", color: ink },
      { words: "Ranking F2", color: ink },
      { words: "Subjective report No team yet Q15 Red 3", color: red },
    ]);
  }
});
