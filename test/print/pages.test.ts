// What comes out of the printer, with real PDFs from Chrome: as many pages as promised, nothing cut, and every question on every sheet.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { PAPERS, type Paper } from "../../src/app/print/paper.ts";
import { itemsOf } from "../../src/shared/form.ts";
import type { FormDoc, Item } from "../../src/shared/types.ts";
import { eventWith, everything, hard } from "../help/print/forms.ts";
import { faultsOnPaper, pagesIn, printed } from "../help/print/paper.ts";
import { choose, press, settled } from "../help/print/press.ts";
import { forms, looks, question } from "../help/samples.ts";

const { open, problems } = press(5361);

const LAPTOP = { width: 1280, height: 900 };
const FILLED = /From the schedule|One for each/;
const start = { match: forms.match.doc, pit: forms.pit.doc, ranking: forms.ranking.doc, "every widget": forms.every.doc };

/** The number in the sentence below the choices, "162 sheets on 42 pages". */
async function promised(page: Page): Promise<number> {
  const said = await page.getByRole("status").textContent();
  return Number(/on (\d+) pages?/.exec(said!)?.[1]);
}

/** The words on every sheet, one text for each, also when it takes several pages. The pages have to be made before. */
const sheetsOf = (page: Page): Promise<string[]> => page.evaluate(() => {
  const sheets = new Map<string, string>();
  let blank = 0;
  for (const sheet of document.querySelectorAll<HTMLElement>(".papers .sheet:has(.head)")) {
    const isNext = /page [2-9]\d* of/.test(sheet.querySelector(".head")!.textContent!);
    if (!isNext) blank++;
    sheets.set(String(blank), (sheets.get(String(blank)) ?? "") + " " + sheet.textContent);
  }
  return [...sheets.values()];
});
const makePages = async (page: Page) => {
  await page.evaluate(() => dispatchEvent(new Event("beforeprint")));
  await settled(page);
};

/** Everything a form says to a scout. The name of a page is left out when it is the name of the form. */
function wordsOf(doc: FormDoc): string[] {
  const pages = doc.pages.length > 1 ? doc.pages.map(page => page.title).filter(title => title !== doc.title) : [];
  const questions = itemsOf(doc).flatMap(({ label, help, options = [], set }) =>
    [label, help, ...options.map(option => option.label), set.unit, set.extra, set.low, set.high, set.example]);
  return [...pages, ...questions].filter(words => typeof words === "string" && words !== "");
}

/** Prints and compares: the number of pages, their size and where they begin, everything on them, and all words of the form. */
async function check(page: Page, doc: FormDoc, paper: Paper, where: string): Promise<void> {
  const pages = pagesIn(await printed(page)), tops = pages.map(({ first }) => first);
  assert.equal(pages.length, await promised(page), where);
  for (const { width, height } of pages) {
    assert.ok(Math.abs(width * 96 - paper.width) < 2 && Math.abs(height * 96 - paper.height) < 3, where + ": " + width + " by " + height);
  }
  const [first, last] = [Math.min(...tops), Math.max(...tops)];
  assert.ok(first > 0.4 && last - first < 0.005, where + ": the pages begin " + tops + " inches from the edge");
  assert.deepEqual(await faultsOnPaper(page), [], where);
  const sheets = await sheetsOf(page), words = wordsOf(doc);
  assert.ok(sheets.length > 0 && sheets.every(sheet => words.every(some => sheet.includes(some))), where + ": words are missing");
}

for (const [name, doc] of Object.entries({ ...start, ...hard }))
  test("as many pages come out as the screen says, and nothing is cut, near an edge or printed over something else: " + name, async () => {
    const { page } = await open(doc, { ...LAPTOP, event: eventWith(2, 6) });
    for (const kind of ["Blank", FILLED])
      for (const paper of Object.values(PAPERS)) {
        await choose(page, kind);
        await choose(page, paper.name);
        await check(page, doc, paper, paper.name + ", " + kind);
      }
    await page.context().close();
  });

test("the same pages come out on every screen, however it is zoomed", async () => {
  const plans = new Set<string>();
  for (const scale of [0.8, 1, 1.25, 1.5, 3]) {
    const { page } = await open(start["every widget"], { ...LAPTOP, scale, event: eventWith(1, 6) });
    await choose(page, FILLED);
    assert.deepEqual(await faultsOnPaper(page), []);
    plans.add((await page.locator(".papers .columns > div").allTextContents()).join("|"));
    await page.context().close();
  }
  assert.equal(plans.size, 1);
});

/* ---------- what stands on a sheet ---------- */

/** One sheet with these questions. */
const formOf = (...items: Item[]): FormDoc => ({ kind: "form", title: "Match", about: "robot", pages: [{ id: "p_1", title: "Match", items }] });

/** What stands on paper for the first question of this kind, with the number of its boxes, lines and so on. */
const drawnFor = (page: Page, type: string): Promise<string> => page.locator(".preview .question." + type).first().evaluate(question => {
  const wordsIn = (what: string) => [...question.querySelectorAll(what)].map(part => part.textContent!.trim());
  const parts: [name: string, what: string[] | number][] = [
    ["tally", wordsIn(".tally")], ["total", question.querySelectorAll(".box").length], ["circles", wordsIn(".circle")],
    ["ticks", wordsIn(".tick")], ["lines", question.querySelectorAll(".line").length], ["small", wordsIn("small, .unit")],
  ];
  const drawn = parts.filter(([, what]) => (typeof what === "number" ? what > 0 : what.length > 0));
  return [wordsIn(".label"), ...drawn.map(([name, what]) => name + " " + (typeof what === "number" ? what : what.join(" ")))].join(", ");
});

test("every kind of question has its drawing for a pen", async () => {
  const drive = { options: ["Swerve", "Tank"].map(label => ({ id: "o_" + label, label })) };
  const { page } = await open(formOf(
    question("counter", "Cycles"),
    question("rating", "Driver", { low: "Worst", high: "Best", extra: "Can’t tell" }),
    question("yesno", "Broke down?"),
    question("choice", "Drive", { many: true, extra: "Not sure" }, drive),
    question("number", "Height", { unit: "in" }),
    question("text", "Name", { lines: false, example: "First name" }),
    question("photo", "Front", {}, { required: true }),
    question("ranking", "Blue alliance", { side: "blue" }),
    question("heading", "Auto", {}, { help: "First 15 seconds" }),
    question("note", "Be fair."),
    question("stopwatch", "Climb time"),
  ), { ...LAPTOP, event: eventWith(1, 6) });
  await choose(page, FILLED);
  const expected = {
    counter: "Cycles, tally 5 10 15 20 25 30, total 1",
    rating: "Driver, circles 1 2 3 4 5, ticks Can’t tell",
    yesno: "Broke down?, ticks No Yes",
    choice: "Drive, ticks Swerve Tank Not sure, small Pick one or more.",
    number: "Height, lines 1, small in",
    text: "Name, lines 1, small First name",
    photo: "Front, ticks Take a photo with a phone, small Required",
    ranking: "Blue alliance, circles 1st 2nd 3rd 1st 2nd 3rd 1st 2nd 3rd, ticks Incapacitated Incapacitated Incapacitated",
    heading: "Auto, small First 15 seconds",
    note: "Be fair.",
    stopwatch: "Climb time, lines 1", // nobody has drawn this widget for paper
  };
  for (const [type, words] of Object.entries(expected)) assert.equal(await drawnFor(page, type), words);

  assert.match((await page.locator(".preview .rating").first().textContent())!, /Worst12345Best/);
  const robots = await page.locator(".preview .ranking").first().locator(".robot").allTextContents();
  eventWith(1, 6).matches[0]!.blue.forEach((team, n) => assert.ok(robots[n]!.startsWith("Blue " + (n + 1) + team), robots[n]));
  await page.context().close();
});

test("a counter has as many boxes as it needs, and a longer text all the lines there is room for", async () => {
  const cases = [
    [question("counter", "Climbs", { max: 12 }), "Climbs, tally 5 10 12, total 1"],
    [question("counter", "Fuel", { jump: 5 }), "Fuel, tally 5 10 15 20 25 30 35 40 45 50 55 60, total 1"],
    [question("counter", "Notes", { max: 500 }), "Notes, tally 5 10 15 20 25 30 35 40 45 50 55 60, total 1"],
    [question("text", "Comments"), "Comments, lines 13"],
  ] as const;
  for (const [item, words] of cases) {
    const { page } = await open(formOf(item));
    assert.equal(await drawnFor(page, item.type), words);
    await page.context().close();
  }
});

test("a longer text has two lines at least, and when they do not fit, the sheet gets bigger", async () => {
  const counters = ["Auto", "Teleop", "Passes", "Fouls", "Climbs", "Drops"].map(label => question("counter", label));
  const { page } = await open(formOf(...counters, question("text", "Comments"))); // one line would fit on a quarter of a page
  assert.equal(await page.getByRole("status").textContent(), "2 blank sheets on 1 page.");
  await page.context().close();
});

test("long words at the ends of a rating stand below the circles and say which end they mean", async () => {
  const set = { low: "Gets in the way of its partners", high: "Makes both partners better" };
  const { page } = await open(formOf(question("rating", "Teamwork", set)));
  const words = await page.locator(".preview .rating").first().textContent();
  assert.match(words!, /1 means: Gets in the way of its partners\s*5 means: Makes both partners better/);
  await page.context().close();
});

test("a blank sheet asks for match, team, side, seat and scout, and a filled one has everything but the scout", async () => {
  const topOf = async (page: Page) => (await page.locator(".preview .head").first().textContent())!.replace(/\s+/g, " ").trim();
  const event = eventWith(1, 6), { page } = await open(start.match, { ...LAPTOP, event });
  assert.equal(await topOf(page), "Match Team RED123BLUE123Match, version 1 Scout Did not play");
  await choose(page, FILLED);
  await choose(page, "Blue 2");
  const number = event.matches[0]!.blue[1]!, { name } = event.teams.find(team => team.number === number)!;
  assert.equal(await topOf(page), "Q1" + number + "BLUE 2" + name + "Match, version 1 Scout Did not play");
  await page.context().close();

  for (const [doc, words] of [[start.pit, "Team Pit, version 1 Scout"], [start.ranking, "Match Ranking, version 1 Scout"]] as const) {
    const { page } = await open(doc);
    assert.equal(await topOf(page), words);
    await page.context().close();
  }
});

test("the top of all sheets has the same height, whatever stands in it, because the plan counts on it", async () => {
  for (const doc of [start.match, hard["words without a space"]!, start.pit, start.ranking]) {
    const { page } = await open(doc, { ...LAPTOP, event: eventWith(4) });
    await choose(page, FILLED);
    await makePages(page);
    await page.emulateMedia({ media: "print" });
    const heights = await page.locator(".papers .head").evaluateAll(heads => heads.map(head => head.getBoundingClientRect().height));
    assert.equal(new Set(heights).size, 1, doc.title.slice(0, 20) + ": " + heights);
    await page.context().close();
  }
});

/* ---------- printing ---------- */

test("only the sheets are printed, black on white, also in a dark look", async () => {
  const { page } = await open(start.match, { ...LAPTOP, look: looks.hex });
  await makePages(page);
  await page.emulateMedia({ media: "print" });
  const seen = await page.evaluate(() => {
    const styles = [...document.querySelectorAll(".papers *")].filter(part => part.checkVisibility()).map(part => getComputedStyle(part));
    return {
      app: document.querySelector(".screen")!.checkVisibility(),
      scheme: getComputedStyle(document.documentElement).colorScheme,
      ground: getComputedStyle(document.body).backgroundColor,
      ink: [...new Set(styles.flatMap(style => [style.color, style.borderTopColor]))],
    };
  });
  assert.deepEqual(seen, { app: false, scheme: "light", ground: "rgba(0, 0, 0, 0)", ink: ["rgb(0, 0, 0)"] });
  await page.context().close();
});

test("the button prints everything that is chosen now, and so does the menu of the browser", async () => {
  const { page } = await open(start.match, { ...LAPTOP, event: eventWith(4) });
  await page.evaluate(() => {
    window.print = () => { document.title = document.querySelectorAll(".papers > .paper").length + " pages were there"; };
  });
  await choose(page, FILLED);
  await page.getByRole("button", { name: "Print 12 pages" }).click();
  await page.waitForFunction(() => document.title === "12 pages were there");
  await page.getByRole("button", { name: "Print 12 pages" }).waitFor(); // it said "Making the pages" meanwhile
  await choose(page, "Red 2");
  assert.equal(pagesIn(await printed(page)).length, 2);
  await page.context().close();
});

test("a form that was changed gives changed sheets", async () => {
  const { page, world } = await open(start.match, LAPTOP);
  const added = { id: "p_new", title: "Climb", items: everything(1, "Climb", "Fast") };
  await world.publish("form", { ...start.match, pages: [...start.match.pages, added] });
  await page.evaluate(() => window.phone.refresh());
  await settled(page);
  assert.match((await page.locator(".preview .head").first().textContent())!, /version 2/);
  assert.equal(await page.locator(".preview .sheet").first().getByText("12 Climb").count(), 1);
  assert.deepEqual(await faultsOnPaper(page), []);
  assert.equal(pagesIn(await printed(page)).length, await promised(page));
  await page.context().close();
});

test("nothing went wrong in the browser meanwhile", () => {
  assert.deepEqual(problems, []);
});
