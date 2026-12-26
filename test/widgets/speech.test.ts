// What people get who listen to a screen reader, speak to their phone, or only use the keyboard.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forms, type FormName } from "../help/samples.ts";
import { spokenOn } from "../help/speech.ts";
import { LAPTOP, PHONE, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, button } = useGallery();
const PRESSED = ["button", "textbox", "switch", "link"];

test("a screen reader gets the robot, the pages, and every big button with its count", async () => {
  const page = await openForm("match");
  const parts = async () => (await spokenOn(page)).filter(part => ["heading", "navigation", "group", "status", ...PRESSED].includes(part.role));
  const lines = (await parts()).map(part => [part.role, part.name, part.description].filter(Boolean).join(" | "));
  assert.deepEqual(lines, [
    "button | Back", "heading | Team 9980", "navigation | Pages of this form", "button | Match", "button | Finish",
    "heading | Match, Match", "group | Match",
    "button | Auto cycles, add one | 0", "status", "button | Teleop cycles, add one | 0", "status",
    "button | Broke down? | Disabled, stuck, lost power or broken", "button | Undo Nothing tapped yet", "button | Next: Finish",
  ]);
  await button("Auto cycles, add one").tap();
  await button("Broke down?").tap();
  const after = await parts();
  assert.equal(after.find(part => part.name === "Auto cycles, add one")!.description, "1");
  assert.equal(after.find(part => part.name === "Broke down?")!.states.pressed, "true");
  assert.ok(after.some(part => part.name === "Undo Broke down? Yes"));
});

test("a screen reader gets the question with every button", async () => {
  const page = await openForm("match");
  await turnPage(page, "Next: Finish");
  const spoken = await spokenOn(page), names = (role: string) => spoken.filter(part => part.role === role).map(part => part.name);
  assert.deepEqual(names("group"), ["Finish", "Driver rank", "Defense rank", "Comments"]);
  assert.deepEqual(names("textbox"), ["Auto cycles", "Teleop cycles", "Comments"]);
  assert.deepEqual(names("button").slice(3, 15), [
    "One less, Auto cycles", "One more, Auto cycles", "One less, Teleop cycles", "One more, Teleop cycles", "No, Broke down?", "Yes, Broke down?",
    "1, Worst, Driver rank", "2, Driver rank", "3, Driver rank", "4, Driver rank", "5, Best, Driver rank", "Can’t tell, Driver rank",
  ]);
  assert.equal(spoken.find(part => part.name === "No, Broke down?")!.states.pressed, "true");
});

test("a screen reader gets what is missing or wrong, on big buttons too", async () => {
  const spoken = await spokenOn(await open("", PHONE));
  const about = (role: string, name: string) => spoken.find(part => part.role === role && part.name === name)!.description;
  assert.equal(about("group", "Climbed"), "Required Off the ground at the end No answer yet");
  assert.equal(about("group", "Weight"), "Must be 135 or less");
  assert.equal(about("button", "Passes, add one"), "No answer No answer yet");
});

test("a screen reader says it at once when an answer does not fit", async () => {
  const page = await open("", PHONE), place = page.locator('[data-question="q_number_weight"]');
  const box = place.getByRole("textbox"), notice = place.getByRole("status");
  await box.fill("120");
  assert.equal(await notice.textContent(), "");
  await box.fill("136");
  assert.equal(await notice.textContent(), "Must be 135 or less");
});

test("everything that can be pressed has its own name on every page of every form, and it begins with the words on it", async () => {
  for (const form of Object.keys(forms) as FormName[]) {
    const page = await openForm(form);
    for (const [n, { title }] of forms[form].doc.pages.slice(0, 4).entries()) {
      if (n) await turnPage(page, "Next: " + title);
      const names = (await spokenOn(page)).filter(part => PRESSED.includes(part.role)).map(part => part.name);
      assert.ok(names.length > 2 && names.every(Boolean), form + " " + title);
      assert.equal(new Set(names).size, names.length, form + " " + title + ": " + names.filter((name, n) => names.indexOf(name) < n));
      const strange = await page.locator("button[aria-label]").evaluateAll(buttons => buttons.filter(button => {
        const words = (button.querySelector(".big-key-label") ?? button).textContent!.trim();
        return !button.getAttribute("aria-label")!.startsWith(words);
      }).map(button => button.getAttribute("aria-label")));
      assert.deepEqual(strange, [], "people who speak to their phone say what they see");
    }
  }
});

test("the pits and the ranking have names for photos, places and switches", async () => {
  const pit = await openForm("pit");
  await turnPage(pit, "Photos");
  const photos = (await spokenOn(pit)).map(part => part.name);
  assert.ok(photos.includes("Take photo, Whole robot") && photos.includes("Choose photo, Whole robot"));

  const ranking = await openForm("ranking");
  await button("1st, 9971").tap();
  await ranking.getByRole("switch", { name: "Incapacitated, 9971" }).tap();
  const spoken = await spokenOn(ranking), states = (name: string) => spoken.find(part => part.name === name)!.states;
  assert.equal(states("1st, 9971").pressed, "true");
  assert.equal(states("Incapacitated, 9971").checked, "true");
  assert.equal(states("Incapacitated, 9972").checked, "false");
});

test("the Tab key reaches everything on a page, and it always shows where it is", async () => {
  for (const [form, title] of [["match", ""], ["match", "Finish"], ["pit", "Scoring"], ["pit", "Photos"], ["ranking", ""]] as const) {
    const page = await openForm(form, {}, LAPTOP);
    if (title) await turnPage(page, title);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    const all = await page.locator("button, input, textarea").count(), reached = new Set<string>();
    for (let n = 0; n <= all; n++) {
      await page.keyboard.press("Tab");
      const { name, shown } = await page.evaluate(() => {
        const element = document.activeElement!, name = element.getAttribute("aria-label") ?? element.textContent!.trim();
        const outlined = [element, element.closest(".field"), element.closest("label")].filter(one => one !== null);
        const shown = outlined.some(one => {
          const { outlineStyle, outlineWidth } = getComputedStyle(one);
          // The box in a button that picks a file is hidden, and so is a frame around it. The label has to have one.
          return outlineStyle !== "none" && parseFloat(outlineWidth) >= 3 && !one.matches(".hidden-text");
        });
        return { name: element === document.body ? null : name, shown };
      });
      if (name === null) continue; // after the last button the focus leaves the page once
      assert.ok(shown, form + " " + title + ": " + name);
      reached.add(name);
    }
    assert.equal(reached.size, all, form + " " + title);
  }
});
