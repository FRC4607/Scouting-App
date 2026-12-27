// The screen where somebody chooses what to print: that it can be used by everybody, says what comes out, and needs no signal.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import type { EventInfo, FormDoc } from "../../src/shared/types.ts";
import { faultsOn } from "../help/measure.ts";
import { eventWith } from "../help/print/forms.ts";
import { faultsOnPaper, pagesIn, printed } from "../help/print/paper.ts";
import { choose, press, settled } from "../help/print/press.ts";
import { forms, looks } from "../help/samples.ts";

const { open, problems } = press();

const { match, pit, ranking, pages: long } = forms;
const FILLED = /From the schedule|One for each/;
const said = async (page: Page) => (await page.getByRole("status").textContent())!;

test("everything is readable, big enough to press and inside the screen, in every look and on every size of screen", async () => {
  const words = { ...match.doc, title: "Subjective match report with a very long name" };
  for (const look of Object.values(looks)) {
    const { page } = await open(words, { look, event: eventWith(12) });
    for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]] as const) {
      const where = look.preset + " " + width;
      await page.setViewportSize({ width, height });
      await choose(page, "Blank");
      assert.deepEqual(await faultsOn(page), [], where);
      await choose(page, FILLED);
      await choose(page, "Pages are cut");
      assert.deepEqual(await faultsOn(page), [], where + ", filled in");
      await page.locator(".screen-body").evaluate(body => body.scrollTo(0, body.scrollHeight));
      assert.deepEqual(await faultsOn(page), [], where + ", further down");
    }
    await page.context().close();
  }
});

test("the screen says how many sheets and pages come out before anything is printed, and the button says it again", async () => {
  const { page } = await open(match.doc, { event: eventWith(18) }), button = page.locator(".main");
  assert.equal(await said(page), "4 blank sheets on 1 page.");
  assert.equal((await button.textContent())!.trim(), "Print 1 page");
  await choose(page, FILLED);
  assert.equal(await said(page), "120 sheets on 30 pages, 4 on each page."); // 18 matches and 2 without teams, for six scouts
  assert.equal((await button.textContent())!.trim(), "Print 30 pages");
  await choose(page, "Blue 3");
  assert.equal(await said(page), "20 sheets on 5 pages, 4 on each page.");
  await page.getByLabel("From").selectOption("Q3");
  await page.getByLabel("To").selectOption("Q3");
  assert.equal(await said(page), "1 sheet on 1 page.");
  await page.getByLabel("To").selectOption({ label: "Semifinal 12, game 2" });
  assert.equal(await said(page), "17 sheets on 5 pages, 4 on each page.");
  await choose(page, "Blank");
  assert.equal(await said(page), "4 blank sheets on 1 page.");
  await page.context().close();

  const teams = await open(long.doc, { event: eventWith(1) });
  assert.equal(await said(teams.page), "1 blank sheet on 1 page.");
  await choose(teams.page, "One for each team");
  assert.equal(await said(teams.page), "36 sheets on 36 pages.");
  assert.equal(await teams.page.getByLabel("From").count(), 0);
  await teams.page.context().close();

  const matches = await open(ranking.doc, { event: eventWith(7) });
  await choose(matches.page, "One for each match");
  assert.equal(await said(matches.page), "9 sheets on 3 pages, 4 on each page.");
  assert.equal(await matches.page.getByRole("button", { name: "Red 1" }).count(), 0);
  await matches.page.context().close();
});

test("the picture shows the first page as it is printed, for the paper that is chosen", async () => {
  const { page } = await open(match.doc, { width: 1280, height: 900, event: eventWith(18) });
  await choose(page, FILLED);
  const tops = () => page.locator(".preview .big:first-child").allTextContents();
  assert.deepEqual(await tops(), ["Q1", "Q2", "Q3", "Q4"]);
  await choose(page, "Pages are cut");
  assert.deepEqual(await tops(), ["Q1", "Q6", "Q11", "Q16"]);
  const shape = async () => page.getByRole("img", { name: "The first page" }).evaluate(picture => picture.clientWidth / picture.clientHeight);
  assert.equal((await shape()).toFixed(2), "0.77");
  await choose(page, "A4");
  assert.equal((await shape()).toFixed(2), "0.71");
  const { width, height } = pagesIn(await printed(page))[0]!;
  assert.deepEqual([width, height].map(inches => (inches * 25.4).toFixed()), ["210", "297"]);
  await page.context().close();
});

test("it works without signal, with the forms and the schedule that are on the phone", async () => {
  const { page, world } = await open(match.doc, { event: eventWith(4) });
  world.trick = () => "cut";
  await page.reload();
  await page.getByRole("button", { name: FILLED }).waitFor();
  await choose(page, FILLED);
  assert.deepEqual(await faultsOnPaper(page), []);
  assert.equal(pagesIn(await printed(page)).length, 12);
  await page.context().close();
});

test("without a schedule there are blank sheets, and a sentence says why", async () => {
  const cases: [doc: FormDoc, event: EventInfo | null, words: string][] = [
    [match.doc, null, "This phone has no schedule yet, so the sheets cannot be filled in."],
    [match.doc, { ...eventWith(3), matches: [] }, "This phone has no schedule yet, so the sheets cannot be filled in."],
    [pit.doc, { ...eventWith(3), teams: [] }, "This phone has no teams yet, so the sheets cannot be filled in."],
  ];
  for (const [doc, event, words] of cases) {
    const { page } = await open(doc, { event });
    assert.equal(await page.getByRole("button", { name: FILLED }).count(), 0);
    assert.equal(await page.getByText(words).count(), 1);
    assert.match(await said(page), /blank sheets? on 1 page/);
    await page.context().close();
  }
});

test("the screen follows the schedule and the form while it is open, and the keyboard stays where it is", async () => {
  const { page, world } = await open(match.doc, { event: eventWith(5) });
  const refresh = async () => {
    await page.evaluate(() => window.phone.refresh());
    await settled(page);
  };
  await choose(page, FILLED);
  await page.getByLabel("From").selectOption("Q4");
  assert.equal(await said(page), "24 sheets on 6 pages, 4 on each page.");
  world.event = eventWith(2); // Q4 is not there any more
  await refresh();
  assert.equal(await page.getByLabel("From").inputValue(), "qm1");
  assert.equal(await said(page), "24 sheets on 6 pages, 4 on each page.");

  await page.getByRole("button", { name: "A4" }).focus();
  await world.publish("form", { ...match.doc, title: "Match two" });
  await refresh();
  assert.equal(await page.getByRole("heading", { level: 1 }).textContent(), "Match two sheets");
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "A4");

  world.event = null; // the sheets are blank now, and four of them still fit, although the page Match has got a heading
  await refresh();
  assert.equal(await said(page), "4 blank sheets on 1 page.");
  await page.context().close();
});

test("the keyboard is still at the button after printing, for whoever wants the same pages once more", async () => {
  const { page } = await open(match.doc), button = page.locator(".main");
  await page.evaluate(() => { window.print = () => { document.title = "printed"; }; });
  await button.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.title === "printed");
  await button.getByText("Print 1 page").waitFor();
  assert.ok(await button.evaluate(one => one === document.activeElement));
  await page.context().close();
});

test("a form this phone does not have, or a look, gives a sentence and nothing to print", async () => {
  const { page } = await open(match.doc, { look: looks.dunes });
  for (const address of ["/print/other", "/print/look"]) {
    await page.evaluate(to => window.phone.go(to), address);
    await page.getByText("This phone has no such form. Go back and pick another one.").waitFor();
    assert.equal(await page.locator(".main, .papers").count(), 0);
  }
  await page.context().close();
});

test("right after the screen has opened nothing can be pressed, so a double tap on the link before does not print", async () => {
  const { page } = await open(match.doc);
  const pressed = await page.evaluate(async () => {
    const button = document.querySelector<HTMLElement>(".main")!, { left, top } = button.getBoundingClientRect();
    const under = () => button.contains(document.elementFromPoint(left + 9, top + 9));
    const rested = window.phone.rest(); // what App.vue does after every change of screen
    await new Promise(requestAnimationFrame);
    const before = under();
    await rested;
    return [before, under(), document.activeElement!.tagName, document.title];
  });
  assert.deepEqual(pressed, [false, true, "H1", "Match sheets, CIS Scouting"]);
  await page.context().close();
});

test("everything can be done with the keyboard and has a name for a screen reader", async () => {
  const { page } = await open(match.doc, { width: 1280, height: 900, event: eventWith(4) });
  const hit = async (key: string) => { await page.keyboard.press(key); await settled(page); };
  /** Where the keyboard is, in the words of a screen reader, and whether everybody sees it. */
  const here = () => page.evaluate(() => {
    const element = document.activeElement as HTMLButtonElement | HTMLSelectElement, group = element.closest("[role=group]");
    const heading = document.getElementById(group?.getAttribute("aria-labelledby") ?? "")?.textContent;
    const name = element.getAttribute("aria-label") ?? (element.labels[0]?.firstChild ?? element).textContent!.trim();
    const { outlineStyle, outlineWidth } = getComputedStyle(element.closest(".field") ?? element);
    return {
      name: [heading, name, element.getAttribute("aria-pressed") === "true" && "on"].filter(Boolean).join(", "),
      isShown: outlineStyle !== "none" && parseFloat(outlineWidth) >= 3,
    };
  });
  await hit("Tab");
  await hit("Tab");
  await hit("Tab");
  assert.equal((await here()).name, "Sheets, From the schedule");
  await hit("Enter");
  const reached: string[] = [(await here()).name];
  while (reached.at(-1) !== "Print 12 pages") {
    await hit("Tab");
    const { name, isShown } = await here();
    assert.ok(isShown, "nobody sees that the keyboard is at " + name);
    assert.ok(reached.push(name) < 30, reached.join(" | "));
  }
  assert.deepEqual(reached, [
    "Sheets, From the schedule, on", "Robots, All six, on", "Robots, Red 1", "Robots, Red 2", "Robots, Red 3", "Robots, Blue 1",
    "Robots, Blue 2", "Robots, Blue 3", "From", "To", "After printing, Pages stay whole, on", "After printing, Pages are cut",
    "Paper, US Letter, on", "Paper, A4", "Print 12 pages",
  ]);
  await page.context().close();
});

test("nothing went wrong in the browser meanwhile", () => {
  assert.deepEqual(problems, []);
});
