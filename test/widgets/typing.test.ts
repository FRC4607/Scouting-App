// Numbers and texts that are typed or pasted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answerOf, changeOutside, PHONE, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, example } = useGallery();

/* ---------- numbers ---------- */

const EMPTY = "Empty, with and without a unit"; // the example that most tests use

test("a number keeps what is typed while it is typed", async () => {
  const page = await open("", PHONE);
  const place = example("number", EMPTY), box = place.getByRole("textbox", { name: "Robot height, in" }), seen = [];
  await box.focus();
  for (const key of ["2", "8", ".", "5", "0"]) {
    await page.keyboard.press(key);
    seen.push([await box.inputValue(), await answerOf(place)]);
  }
  assert.deepEqual(seen, [["2", 2], ["28", 28], ["28.", 28], ["28.5", 28.5], ["28.50", 28.5]]);
  await box.blur();
  assert.equal(await box.inputValue(), "28.5");
});

test("a number understands a comma, thousands, a sign and a real zero", async () => {
  await open("", PHONE);
  const place = example("number", EMPTY), box = place.getByRole("textbox", { name: "Robot height, in" }), seen = [];
  for (const words of ["2,5", "0,125", "1,200", "12,345.5", "-3", ".5", " 7 ", "0", ""]) {
    await box.fill(words);
    seen.push(await answerOf(place));
  }
  assert.deepEqual(seen, [2.5, 0.125, 1200, 12345.5, -3, 0.5, 7, 0, null]);
  assert.equal(await place.getByText("Must be a number").count(), 0);
});

test("words in a box for a number are kept and flagged, not dropped", async () => {
  const page = await open("", PHONE);
  const place = example("number", EMPTY), box = place.getByRole("textbox", { name: "Robot height, in" });
  for (const words of ["about 20", "12 ft", "1.2.3", "0x10", "1e5", "Infinity", "--1"]) {
    await box.fill(words);
    await box.blur();
    assert.deepEqual([await box.inputValue(), await answerOf(place)], [words, words]);
    assert.equal(await place.getByText("Must be a number").count(), 1, words);
  }
  await box.fill("-");
  assert.equal(await place.getByText("Must be a number").count(), 0, "a sign is the start of a number");
  await box.fill("");
  await page.keyboard.insertText("9".repeat(400)); // pasted
  assert.equal((await box.inputValue()).length, 40, "no number is longer");
});

test("what was typed for a number is still there after another page, also when it is none", async () => {
  const page = await openForm("every");
  await turnPage(page, "Next: Small");
  await page.getByRole("textbox", { name: "Number, in" }).fill("28 or 29");
  await turnPage(page, "Big");
  await turnPage(page, "Small");
  assert.equal(await page.getByRole("textbox", { name: "Number, in" }).inputValue(), "28 or 29");
  assert.equal(await page.locator('[data-question="q_number_number"]').getByText("Must be a number").count(), 1);
});

test("a number that does not fit is stored and flagged", async () => {
  await open("", PHONE);
  const place = example("number", "Does not fit");
  assert.equal(await answerOf(place), 160);
  assert.equal(await place.getByText("Must be 135 or less").count(), 1);
  await place.getByRole("textbox").fill("120");
  assert.equal(await place.getByText("Must be 135 or less").count(), 0);
});

test("a number shows an answer that was changed somewhere else, not the old words", async () => {
  await open("", PHONE);
  const place = example("number", "Not a number"), box = place.getByRole("textbox");
  assert.equal(await box.inputValue(), "about 20");
  await box.fill("20 or 30");
  await changeOutside(place, "q_number_hopper_size", 45);
  assert.equal(await box.inputValue(), "45");
  assert.equal(await place.getByText("Must be a number").count(), 0);
});

/* ---------- texts ---------- */

test("text is stored as it was typed, also the word na, and an emptied box is no answer", async () => {
  await open("", PHONE);
  const place = example("text", "Empty"), box = place.getByRole("textbox", { name: "Battery condition" });
  await box.fill("na");
  assert.equal(await answerOf(place), "na");
  await box.fill("Two old ones\nand “three” new ones 🔋");
  assert.equal(await answerOf(place), "Two old ones\nand “three” new ones 🔋");
  await box.fill("");
  assert.equal(await answerOf(place), null);
});

test("a box for text takes no more than the server keeps", async () => {
  const page = await open("", PHONE);
  const place = example("text", "Empty"), box = place.getByRole("textbox", { name: "Battery condition" });
  await box.fill("x".repeat(3999));
  await box.press("End");
  await page.keyboard.type("yyy");
  assert.equal(String(await answerOf(place)).length, 4000);
});

test("all of a long text can be read, while it is typed and in a saved report", async () => {
  await open("", PHONE);
  const typing = example("text", "Empty").getByRole("textbox"), reading = example("states", "Read only").getByRole("textbox", { name: "Notes" });
  const long = "Fast cycles, clean driving.\n".repeat(60);
  await typing.fill(long);
  await changeOutside(example("states", "Read only"), "q_text_notes", long);
  const line = example("text", "One line with a long answer").getByRole("textbox");
  for (const [box, name] of [[typing, "typing"], [reading, "reading"], [line, "one line"]] as const) {
    const [shown, all] = await box.evaluate(element => [element.clientHeight, element.scrollHeight]);
    assert.ok(shown! >= all!, name + " shows " + shown + " of " + all + " px");
    assert.ok(await box.evaluate(element => element.scrollWidth <= element.clientWidth), name);
  }
});

test("a text of one line stays one line", async () => {
  const page = await open("", PHONE);
  const place = example("text", "One line"), box = place.getByRole("textbox", { name: "Other brand" });
  await box.focus();
  await page.keyboard.insertText("Yuasa\nand two others"); // pasted
  assert.equal(await answerOf(place), "Yuasa and two others");
  await page.keyboard.press("Enter");
  assert.equal(await answerOf(place), "Yuasa and two others");
  assert.ok(await box.evaluate(element => element !== document.activeElement), "Enter closes the keyboard of the phone");
});
