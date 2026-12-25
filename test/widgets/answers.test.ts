// What the buttons of a form store: yes or no, rating, choice and ranking. That a saved report does not change, and what happens with a damaged one.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator } from "playwright-core";
import { checkAnswer, checkAnswers, questionsOf, startAnswers } from "../../src/shared/form.ts";
import { breathe } from "../help/hands.ts";
import { forms } from "../help/samples.ts";
import { answerOf, answersOf, changeOutside, PHONE, picture, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, stored, example, button } = useGallery();

/** Taps these buttons one after the other and gives back the answer before the first and after every one. */
async function answersAfter(place: Locator, names: string[]) {
  const seen = [await answerOf(place)];
  for (const [n, name] of names.entries()) {
    if (name === names[n - 1]) await breathe(place.page());
    await button(name, place).tap();
    seen.push(await answerOf(place));
  }
  return seen;
}

/* ---------- one question ---------- */

test("yes or no stores true and false, and the second tap on an answer empties it", async () => {
  await open("", PHONE);
  const names = ["No", "Yes", "Yes", "No", "No"].map(word => word + ", Can go over the bump?");
  assert.deepEqual(await answersAfter(example("yesno", "Empty"), names), [null, false, true, null, false, null]);
});

test("the extra button of a rating stores na and never a number", async () => {
  await open("", PHONE);
  const names = ["1, Worst", "4", "Can’t tell", "Can’t tell", "5, Best", "5, Best"].map(words => words + ", Driver rank");
  assert.deepEqual(await answersAfter(example("rating", "Empty"), names), [null, 1, 4, "na", null, 5, null]);
});

test("a choice stores the id of one option", async () => {
  await open("", PHONE);
  const names = ["Java", "C++", "C++"].map(option => option + ", Programming language");
  assert.deepEqual(await answersAfter(example("choice", "Empty"), names), [null, "o_java", "o_c_", null]);
});

test("a choice of several keeps the order of the form, and the extra button never stands next to an option", async () => {
  await open("", PHONE);
  const names = ["Middle", "Left", "Not sure", "Far side", "Left", "Far side", "Left"].map(option => option + ", Where does it score?");
  assert.deepEqual(await answersAfter(example("choice", "Several"), names), [
    ["o_left", "o_right"],
    ["o_left", "o_middle", "o_right"],
    ["o_middle", "o_right"],
    "na",
    ["o_far_side"],
    ["o_left", "o_far_side"],
    ["o_left"],
    null,
  ]);
});

/* ---------- team ranking ---------- */

test("a ranking allows ties, keeps the switch apart from the place, and is empty again when everything is taken back", async () => {
  const page = await open("", PHONE);
  const place = example("ranking", "Empty"), out = (team: string) => place.getByRole("switch", { name: "Incapacitated, " + team });
  await button("1st, 9971", place).tap();
  await button("1st, 9972", place).tap();
  await out("9972").tap();
  await out("9973").tap();
  assert.deepEqual(await answerOf(place), { 9971: { place: 1 }, 9972: { place: 1, out: true }, 9973: { place: null, out: true } });
  await button("3rd, 9972", place).tap();
  await breathe(page);
  await out("9973").tap();
  assert.deepEqual(await answerOf(place), { 9971: { place: 1 }, 9972: { place: 3, out: true } });
  await button("1st, 9971", place).tap();
  await button("3rd, 9972", place).tap();
  await out("9972").tap();
  assert.equal(await answerOf(place), null);
});

test("a ranking takes its robots from the alliance in its settings and says when there are none", async () => {
  await open("", PHONE);
  const robots = (name: string) => example("ranking", name).locator("li b").allInnerTexts();
  assert.deepEqual(await robots("Empty"), ["9971", "9972", "9973"]);
  assert.deepEqual(await robots("A tie and a robot that broke down"), ["9974", "9980", "9980B"]);
  const none = example("ranking", "No match");
  assert.match(await none.innerText(), /No robots are known for this match\. Pick a match from the schedule\./);
  assert.equal(await none.getByRole("button").count(), 0);
});

test("a robot that was ranked stays visible when the schedule changes", async () => {
  await open("", PHONE);
  const place = example("ranking", "No match");
  await changeOutside(place, "q_ranking_red_alliance_no_match", { 9999: { place: 2 } });
  assert.deepEqual(await place.locator("li b").allInnerTexts(), ["9999"]);
});

/* ---------- whole forms ---------- */

test("whatever a scout presses, the answers fit the rules the server checks", async () => {
  for (const name of ["match", "pit", "ranking", "eight", "every"] as const) {
    const page = await openForm(name), { doc } = forms[name];
    for (const [n, { title }] of doc.pages.entries()) {
      if (n) await turnPage(page, "Next: " + title);
      await page.evaluate(async () => {
        let random = 7;
        const next = (below: number) => (random = (random * 48271) % 2147483647) % below; // the same presses in every run
        for (let press = 0; press < 200; press++) {
          const buttons = document.querySelectorAll<HTMLElement>(".screen-body button");
          buttons[next(buttons.length)]?.click();
          await Promise.resolve(); // Vue draws the new answer
        }
      });
    }
    const answers = await stored();
    assert.notDeepEqual(answers, startAnswers(doc));
    assert.deepEqual(checkAnswers(doc, answers), {}, name);
    assert.deepEqual(Object.keys(answers).sort(), Object.keys(startAnswers(doc)).sort(), "every question is still there, and nothing else");
  }
});

test("a saved report that is only read cannot be changed by finger, mouse or keyboard, and does not tell anybody what to do", async () => {
  await open("", PHONE);
  for (const place of [example("states", "Read only"), example("big", "Read only")]) {
    const was = await answersOf(place);
    for (const element of await place.getByRole("button").or(place.getByRole("switch")).all()) {
      assert.ok(await element.isDisabled());
      await element.tap({ force: true });
      await element.evaluate((node: HTMLElement) => node.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0 })));
    }
    for (const box of await place.getByRole("textbox").all()) assert.ok(await box.isDisabled());
    assert.deepEqual(await answersOf(place), was);
    assert.equal(await place.getByText(/Take|Choose|Tap|Remove/).filter({ visible: true }).count(), 0);
  }
  const notes = example("states", "Read only").getByRole("textbox", { name: "Notes" });
  const opacity = await notes.evaluate(box => getComputedStyle(box, "::placeholder").opacity);
  assert.equal(opacity, "0", "the example in an empty box would look like an answer");
});

/* ---------- damaged reports ---------- */

// Reports from an older or broken app can hold anything. They are shown and flagged, and nothing gets stuck.
const { doc } = forms.every, questions = questionsOf(doc);

const WRONG = ["na", "5", 2.5, true, ["a", "b"], { a: 1 }, { 9971: null }, []];

test("every widget survives any answer, and the next press makes it right again", async () => {
  for (const wrong of WRONG) {
    const page = await openForm("every", Object.fromEntries(Object.keys(startAnswers(doc)).map(id => [id, wrong])));
    for (const name of ["Big count, add one", "Big yes or no"]) await button(name).tap();
    await turnPage(page, "Next: Small");
    assert.equal(await page.locator(".question").count(), doc.pages[1]!.items.length, JSON.stringify(wrong));
    // One for every widget with buttons, also for a new one.
    const presses = ["One more, Small count", "Yes, Small yes or no", "4, Rating", "Left, One", "Up, Several", "1st, 9971"];
    for (const name of presses) await button(name).tap();
    await page.getByRole("textbox", { name: "Number, in" }).fill("28");
    await page.getByRole("textbox", { name: "Text" }).fill("Fine");
    await page.getByLabel("Take photo, Photo").setInputFiles(picture("red"));
    await page.locator('[data-question="q_photo_photo"] .remove').last().waitFor();

    const answers = await stored(), stillWrong = questions.filter(item => checkAnswer(item, answers[item.id])).map(item => item.type);
    // A list may name pictures that are somewhere, so they stay until somebody takes them out.
    assert.deepEqual(stillWrong, Array.isArray(wrong) && wrong.length ? ["photo"] : [], JSON.stringify(wrong));
    assert.deepEqual(answers.q_ranking_ranking, { 9971: { place: 1 } }, JSON.stringify(wrong));
    await page.context().close();
  }
});

test("an answer of the wrong kind never looks like a real one, and the big button says what is wrong", async () => {
  for (const wrong of ["na", "false", ["x"]]) {
    const page = await openForm("every", { q_counter_big_count: wrong, q_yesno_big_yes_or_no: wrong });
    assert.deepEqual(await page.locator(".big-key-value").allInnerTexts(), ["–", "–"], JSON.stringify(wrong));
    assert.deepEqual(await page.locator(".big-key-hint").allInnerTexts(), ["Must be a number", "Must be yes or no"]);
    await turnPage(page, "Next: Small");
    assert.equal(await page.getByRole("textbox", { name: "Big count" }).inputValue(), "", "in the check before saving");
    await button("One more, Big count").tap();
    assert.equal((await stored()).q_counter_big_count, 1);
  }
});
