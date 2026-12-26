// Every kind of setting in the panel of the editor: what is typed, tapped and picked there, what is stored of it, and what is refused.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { replay } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import type { FormDoc, Item, PageDoc } from "../../src/shared/types.ts";
import { designFile } from "../../src/server/db/designs.ts";
import { begin, change, draftOf, itemOn, itemsOn, openEditor, PHONE, pick, turnTo } from "../help/screens/canvas.ts";
import { publishNow } from "../help/screens/event.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const FINISH_PAGE = "p_1132357aff3e"; // of src/server/start/match.json
const box = (page: Page, label: string) => page.locator(".panel").getByLabel(label, { exact: true });
const items = (doc: unknown) => ((doc as PageDoc).items ?? itemsOf(doc as FormDoc)) as Item[];
/** Waits until the server has this for a question or a tile. A change is on its way for half a second. */
async function isStored(slug: string, label: string, wanted: Partial<Item>): Promise<void> {
  for (const start = Date.now(); ; await new Promise(done => setTimeout(done, 100))) {
    const item = items(replay((await designFile(here.db, slug))!.doc, await draftOf(here, slug))).find(one => one.label === label);
    const found = Object.fromEntries(Object.keys(wanted).map(key => [key, item?.[key as keyof Item]]));
    try {
      return assert.deepEqual(found, wanted);
    } catch (problem) {
      if (Date.now() - start > 10_000) throw problem;
    }
  }
}

/* ---------- words ---------- */

test("every letter of a label stands on the canvas at once, and a whole word is one step of Undo", async () => {
  const page = await begin(here, "match");
  await turnTo(page, "Finish");
  await pick(page, "Driver rank");
  await box(page, "Label").focus();
  await page.keyboard.press("End");
  for (const letter of " of 2") await page.keyboard.type(letter);
  assert.deepEqual(await itemsOn(page), ["Driver rank of 2", "Defense rank", "Comments"]);
  await box(page, "Help text").focus();
  await page.keyboard.type("From the stands");
  await page.locator(".canvas").getByText("From the stands").waitFor();

  await button(page, "Undo").click();
  assert.deepEqual([await box(page, "Label").inputValue(), await box(page, "Help text").inputValue()], ["Driver rank of 2", ""]);
  await button(page, "Undo").click();
  assert.equal(await box(page, "Label").inputValue(), "Driver rank");
  assert.equal(await button(page, "Undo").getAttribute("aria-disabled"), "true");
});

test("a box for words grows with them, keeps one line, takes no more than fits, and forgets the space a phone leaves at the end", async () => {
  const page = await begin(here, "match"), long = "How many times did it drive over the bump and come back with a piece of the game in its hands ";
  await pick(page, "Teleop cycles");
  const label = box(page, "Label"), low = (await label.boundingBox())!.height;
  await label.fill("");
  await page.keyboard.insertText(long + "\n" + "x".repeat(99)); // pasted
  assert.match(await label.inputValue(), /in its hands x{10,}$/);
  assert.ok((await label.inputValue()).length <= 120);
  assert.ok((await label.boundingBox())!.height > low * 2, "all of it can be read");
  await label.fill("Fuel ");
  await page.keyboard.press("Enter");
  assert.equal(await label.inputValue(), "Fuel");
  await isStored("match", "Fuel", { column: "teleop_cycles" });
});

test("Enter closes the keyboard of a phone, and with a real keyboard Tab goes on from the same box", async () => {
  const isIn = (page: Page, name: string) => box(page, name).evaluate(element => element === document.activeElement);
  const phone = await begin(here, "match", [], PHONE);
  await itemOn(phone, "Teleop cycles").tap();
  await box(phone, "Label").tap();
  await phone.keyboard.press("Enter");
  assert.equal(await isIn(phone, "Label"), false);
  const page = await begin(here, "match");
  await itemOn(page, "Teleop cycles").focus();
  for (const key of ["Enter", "Enter"]) await page.keyboard.press(key);
  assert.equal(await isIn(page, "Label"), true);
  await page.keyboard.press("Tab");
  assert.equal(await isIn(page, "Help text"), true);
  await page.keyboard.press("Tab");
  await page.keyboard.type("2.5");
  await page.keyboard.press("Enter");
  await page.getByText("Must be a whole number.").waitFor(); // it says so at once, and not only when somebody leaves the box
});

/* ---------- numbers ---------- */

test("a number takes a comma, an emptied box is the start value again, and what does not fit is refused with the reason", async () => {
  const page = await begin(here, "pit");
  await turnTo(page, "Photos");
  await pick(page, "Drivetrain");
  const most = box(page, "Most photos"), wrong = page.locator(".panel .wrong:not(:empty)");
  const type = async (words: string) => {
    await most.fill(words);
    await most.blur();
  };
  await type("5");
  await isStored("pit", "Drivetrain", { set: { most: 5 } });
  for (const [words, reason] of [["0", "Must be 1 to 10. It is still 5."], ["11", "Must be 1 to 10. It is still 5."], ["2,5", "Must be a whole number. It is still 5."], ["a few", "Must be a number. It is still 5."]] as const) {
    await type(words);
    await wrong.waitFor();
    assert.deepEqual([await wrong.textContent(), await most.inputValue(), await most.getAttribute("aria-invalid")], [reason, words, "true"]);
  }
  await most.fill("7");
  assert.equal(await wrong.count(), 0, "nothing is said while somebody types");
  await isStored("pit", "Drivetrain", { set: { most: 7 } });
  await most.fill("");
  assert.equal(await most.getAttribute("placeholder"), "3");
  await most.blur();
  await isStored("pit", "Drivetrain", { set: {} });
  await page.waitForFunction(box => (box as HTMLTextAreaElement).value === "3", await most.elementHandle());

  await turnTo(page, "Robot");
  await pick(page, "Robot height");
  await box(page, "Highest value").fill("1,5");
  await box(page, "Lowest value").fill("-2");
  await isStored("pit", "Robot height", { set: { unit: "in", min: -2, max: 1.5 } });
  await box(page, "Lowest value").fill("");
  await isStored("pit", "Robot height", { set: { unit: "in", max: 1.5 } });
});

test("Undo and other people change a number also while something wrong stands in its box", async () => {
  const page = await begin(here, "pit");
  await turnTo(page, "Photos");
  await pick(page, "Drivetrain");
  const most = box(page, "Most photos");
  await most.fill("5");
  await most.fill("99");
  await most.blur();
  await page.getByText("It is still 5.").waitFor();
  await button(page, "Undo").click();
  assert.equal(await most.inputValue(), "3");
  assert.equal(await page.getByText("It is still").count(), 0);
});

/* ---------- one of a few ---------- */

test("yes or no and one of a few words are one tap, and going back to the start value stores nothing", async () => {
  const page = await begin(here, "match"), press = (name: string) => button(page, name).click();
  await pick(page, "Auto cycles");
  await press("No answer, If nobody taps it");
  await isStored("match", "Auto cycles", { set: { untapped: "No answer" } });
  await press("0, If nobody taps it");
  await isStored("match", "Auto cycles", { set: {} });
  await turnTo(page, "Finish");
  await pick(page, "Comments");
  await press("No, Several lines");
  await press("Yes, Required");
  await isStored("match", "Comments", { set: { lines: false }, required: true });
  await press("Yes, Several lines");
  await press("No, Required");
  await isStored("match", "Comments", { set: {}, required: undefined });
});

test("the width says when a phone draws it wider", async () => {
  const page = await begin(here, "match"), hint = page.getByText(/^Phones show it/);
  await pick(page, "Auto cycles");
  assert.equal(await hint.count(), 0);
  await button(page, "1/4, Width").click();
  assert.equal(await hint.textContent(), "Phones show it half width so it stays easy to tap.");
  await isStored("match", "Auto cycles", { width: "quarter" });
  await turnTo(page, "Finish");
  await pick(page, "Driver rank");
  await button(page, "1/2, Width").click();
  assert.equal(await hint.textContent(), "Phones show it full width so it stays easy to tap.");
});

test("a page with big buttons leaves out what means nothing there", async () => {
  const page = await begin(here, "match"), there = async () => [await box(page, "Second button adds").count(), await button(page, "Yes, Required").count()];
  await pick(page, "Auto cycles");
  assert.deepEqual(await there(), [0, 0], "a big button has no second one, and its count begins with a real 0");
  await button(page, "No answer, If nobody taps it").click();
  assert.deepEqual(await there(), [0, 1], "now it can be empty");
  await button(page, "0, If nobody taps it").click();
  await box(page, "Page").selectOption({ label: "Finish" });
  await itemOn(page, "Auto cycles").and(page.locator("[aria-current]")).waitFor();
  assert.deepEqual(await there(), [1, 0]);
  await pick(page, "Driver rank");
  assert.deepEqual(await there(), [0, 1]);
  const pages = box(page, "Page").locator("option");
  assert.deepEqual(await pages.evaluateAll(all => all.map(one => [one.textContent!.trim(), (one as HTMLOptionElement).disabled])), [["Match, big buttons", true], ["Finish", false]]);
});

test("a setting that is locked says why, also when no report has answered the question yet", async () => {
  const page = await begin(here, "ranking");
  await pick(page, "Red alliance");
  await page.getByText("This cannot change any more, because reports may already use it.").waitFor();
  await page.getByText("Column red, text, 0 answers.").waitFor();
});

/* ---------- lists ---------- */

test("the arrow keys look through a list, and nothing changes before Enter picks", async () => {
  const press = async (page: Page, list: string, ...keys: string[]) => {
    await box(page, list).focus();
    for (const key of keys) await page.keyboard.press(key);
  };
  const table = await begin(here, "teams");
  await pick(table, "All teams");
  await press(table, "Add a question, Columns", "ArrowDown", "ArrowDown", "ArrowDown");
  assert.deepEqual(await draftOf(here, "teams"), []);
  await table.keyboard.press("Enter");
  await table.locator(".panel .names li").waitFor();
  assert.equal(await table.locator(".panel .names li").count(), 1);

  const tile = await begin(here, "team");
  await pick(tile, "Driver rank");
  await box(tile, "Label").fill("How well it drives");
  await press(tile, "Question", "ArrowDown", "ArrowUp", "ArrowDown", "Enter"); // the first one opens the list
  assert.equal(await box(tile, "Label").inputValue(), "How well it drives", "it is still about the same question");
  await press(tile, "Question", "t");
  await tile.keyboard.press("Escape");
  assert.equal(await box(tile, "Label").inputValue(), "How well it drives", "a letter opens the list as well");

  const form = await begin(here, "match", [{ do: "add", value: { id: "p_third", title: "Third", items: [] }, home: "", after: FINISH_PAGE }]);
  await turnTo(form, "Finish");
  await pick(form, "Driver rank");
  await press(form, "Page", "ArrowDown", "ArrowDown", "ArrowUp", "Enter");
  assert.deepEqual(await itemsOn(form), ["Driver rank", "Defense rank", "Comments"]);
});

/* ---------- questions of a tile ---------- */

/** What a list offers, with the group of each. */
const offers = (page: Page, label: string) => box(page, label).locator("option").evaluateAll(all =>
  all.map(one => [(one.parentElement as HTMLOptGroupElement).label, one.textContent!.trim()].filter(Boolean).join(": ")));

test("a tile picks from the questions of all forms, and loses its own words when it shows another one", async () => {
  await publishNow(here, "match", (doc: FormDoc) => {
    doc.pages[1]!.items = doc.pages[1]!.items.filter(item => item.label !== "Defense rank");
    return doc;
  });
  const page = await begin(here, "team");
  await change(here, "pit", [{ do: "set", part: "", key: "title", to: "Pits" }]);
  await openEditor(page, "team");
  await pick(page, "Driver rank");
  assert.equal(await box(page, "Label").getAttribute("placeholder"), "Driver rank", "it has the words of its question");
  await box(page, "Label").fill("How well it drives");
  const offered = await offers(page, "Question");
  assert.deepEqual(offered.slice(0, 5), ["Match: Auto cycles", "Match: Teleop cycles", "Match: Broke down?", "Match: Driver rank", "Match: Defense rank, no longer asked"]);
  assert.ok(offered.includes("Pit: Robot height") && !offered.includes("Match: Comments"), "a text is no number");
  assert.equal(await page.getByText("If you miss a question of Pit, publish that form first.").count(), 1);

  await box(page, "Question").selectOption({ label: "Defense rank, no longer asked" });
  assert.deepEqual([await box(page, "Label").inputValue(), await box(page, "Label").getAttribute("placeholder")], ["", "Defense rank"]);
  await button(page, "Undo").click();
  assert.equal(await box(page, "Label").inputValue(), "How well it drives", "both come back in one step");
  assert.equal(await box(page, "Question").evaluate(list => (list as HTMLSelectElement).selectedOptions[0]!.textContent), "Driver rank");

  await pick(page, "What scouts wrote");
  assert.equal((await offers(page, "Question"))[0], "All comments");
  await box(page, "Question").selectOption({ label: "Comments" });
  assert.equal(await box(page, "Label").inputValue(), "");
  await box(page, "Question").selectOption({ label: "All comments" });
  assert.equal(await box(page, "Label").inputValue(), "Comments", "with all of them it needs a name of its own");
  await isStored("team", "Comments", { set: {} });
});

test("the columns of the team table are picked one after the other, sorted and taken out again", async () => {
  const page = await begin(here, "teams"), panel = page.locator(".panel"), columns = async () => (await panel.locator("li").allTextContents()).map(words => words.trim());
  await pick(page, "All teams");
  await panel.getByText("The first five of the match form, until you add your own.").waitFor();
  const add = (label: string) => box(page, "Add a question, Columns").selectOption({ label });
  await add("Driver rank");
  await add("Teleop cycles");
  await add("Robot height");
  assert.deepEqual(await columns(), ["Driver rank", "Teleop cycles", "Robot height"]);
  assert.equal((await offers(page, "Add a question, Columns")).includes("Match: Driver rank"), false, "none can stand there twice");
  await button(page, "Move Robot height up").click();
  await button(page, "Remove Driver rank").click();
  assert.deepEqual(await columns(), ["Robot height", "Teleop cycles"]);
  const known = (await designFile(here.db, "teams"))!.asked, idOf = (label: string) => known.find(q => q.label === label)!.id;
  await isStored("teams", "All teams", { set: { questions: ["Robot height", "Teleop cycles"].map(idOf) } });
  assert.equal(await box(page, "Label").inputValue(), "All teams", "these words are about the table and not about one question");

  for (const id of ["Robot height", "Teleop cycles"]) await button(page, "Remove " + id).click();
  await isStored("teams", "All teams", { set: {} });
  for (let n = 0; n < 12; n++) await box(page, "Add a question, Columns").selectOption({ index: 1 });
  await panel.getByText("No more than 12 fit.").waitFor();
  assert.equal(await box(page, "Add a question, Columns").count(), 0);
});
