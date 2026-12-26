// The panel of the editor as an admin uses it: a form for a new game, what is missing, what comes back, pages, locks, and other people.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Locator, Page } from "playwright-core";
import { partIn, replay, type Edit } from "../../src/shared/draft.ts";
import { itemsOf, questionsOf } from "../../src/shared/form.ts";
import { previewOf } from "../../src/shared/preview.ts";
import type { FormDoc, Item, PageDoc } from "../../src/shared/types.ts";
import { designFile } from "../../src/server/db/designs.ts";
import { widgets } from "../../src/widgets/index.ts";
import { doubleTap } from "../help/hands.ts";
import { begin, brokenIn, change, draftOf, itemOn, itemsOn, LAPTOP, openEditor, PHONE, pick, turnTo } from "../help/screens/canvas.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { LONG, looks } from "../help/samples.ts";
import { publishNow } from "../help/screens/event.ts";
import { TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const SMALL = { ...PHONE, viewport: { width: 360, height: 640 } };
const box = (page: Page, label: string) => page.locator(".panel").getByLabel(label, { exact: true });
const inPanel = (page: Page, name: string | RegExp) => page.locator(".panel").getByRole("button", { name, exact: typeof name === "string" });
/** What the keyboard stands on. */
const focused = (page: Page) => page.evaluate(() => {
  const { activeElement: at } = document, words = at === document.body ? "nothing" : at!.textContent!.trim();
  return at!.getAttribute("aria-label") ?? (at as HTMLInputElement).labels?.[0]?.textContent ?? (words || (at as HTMLElement).title);
});

/** The editor looks every ten seconds what others have changed, and at once when the signal comes back. */
async function askNow(page: Page): Promise<void> {
  for (const isOffline of [true, false]) await page.context().setOffline(isOffline);
}
/** The form with its draft, as the server has it, and what a publish would say about it. Waits for the last change. */
async function draftOn(slug: string, isThere: (doc: FormDoc) => boolean): Promise<{ doc: FormDoc; stops: string[] }> {
  for (const start = Date.now(); Date.now() - start < 10_000; await new Promise(done => setTimeout(done, 100))) {
    const file = (await designFile(here.db, slug))!, doc = replay(file.doc, await draftOf(here, slug)) as FormDoc;
    if (isThere(doc)) return { doc, stops: previewOf(doc, file.base === null ? null : file.doc, file.base !== null, file.asked, file.saved).stops.map(({ says }) => says) };
  }
  throw new Error("The server never got the last change");
}
const outline = (doc: FormDoc) => doc.pages.map(page => page.title + ": " + page.items.map(({ type, label }) => type + " " + label).join(", "));

/** What a form can ask, by the names in the menu. A new widget is in it by itself. */
const QUESTIONS = [...widgets.values()].filter(({ kind, on }) => kind && on.includes("form")).map(({ name }) => name);

/* ---------- a form for a new game ---------- */

/** Nine new questions, on the page with big buttons and on the one after it. */
const FUEL = ["Fuel in auto", "Fuel in teleop"], LEVELS = ["None", "Level 1", "Level 2", "Level 3", "Fell off"];
const MORE = [
  ["Choice", "Climb"], ["Counter", "Passes"], ["Counter", "Fouls"], ["Rating", "Accuracy"], ["Yes or no", "Played defense?"], ["Number", "Seconds to climb"],
  ["Text", "Where does it shoot from?"],
] as const;
const WANTED = [
  "Match: yesno Broke down?, counter Fuel in auto, counter Fuel in teleop",
  "Finish: rating Driver rank, text Comments, choice Climb, counter Passes, counter Fouls, rating Accuracy, yesno Played defense?, number Seconds to climb, text Where does it shoot from?",
];
async function isNewGame(): Promise<void> {
  const { doc, stops } = await draftOn("match", doc => outline(doc).join() === WANTED.join());
  assert.deepEqual(stops, []);
  const climb = itemsOf(doc).find(item => item.label === "Climb")!;
  assert.deepEqual(climb.options!.map(option => option.label), LEVELS);
}

test("with a finger on 360 px, the form of a new game is made from the old one in 25 taps and the words of its questions", async () => {
  const page = await begin(here, "match", [], SMALL);
  let taps = 0;
  const tap = async (place: Locator) => {
    await place.tap();
    taps++;
  };
  const takeOff = async (name: string) => {
    await tap(itemOn(page, name));
    await tap(button(page, "Remove"));
  };
  const add = async (from: Locator, type: string, label: string) => {
    await tap(from);
    await tap(inPanel(page, new RegExp("^" + type)));
    await page.keyboard.type(label); // the box for the label waits for it
  };
  await takeOff("Auto cycles");
  await takeOff("Teleop cycles");
  await add(button(page, "Add a question"), "Counter", FUEL[0]!);
  await add(button(page, "Add below " + FUEL[0]), "Counter", FUEL[1]!);
  await tap(page.locator(".canvas .tabs").getByRole("button", { name: "Finish" }));
  await takeOff("Defense rank");
  let last = "";
  for (const [type, label] of MORE) {
    await add(last ? button(page, "Add below " + last) : button(page, "Add a question"), type, label);
    last = label;
    if (type !== "Choice") continue;
    await page.keyboard.press("Enter");
    for (const level of LEVELS) {
      await page.keyboard.type(level);
      await page.keyboard.press("Enter");
    }
  }
  await isNewGame();
  assert.equal(taps, 25);
});

test("the same goes with the keyboard alone", async () => {
  const page = await begin(here, "match"), { keyboard } = page;
  const goTo = async (name: string, back = false) => {
    for (let n = 0; n < 60; n++) {
      if ((await focused(page)).startsWith(name)) return;
      await keyboard.press(back ? "Shift+Tab" : "Tab");
    }
    assert.fail("The keyboard never gets to " + name);
  };
  const press = async (name: string, back = false) => {
    await goTo(name, back);
    await keyboard.press("Enter");
  };
  const takeOff = async (name: string) => {
    await press("Edit " + name);
    assert.equal(await focused(page), "Label");
    await keyboard.press("Escape");
    await press("Remove");
  };
  const add = async (type: string, label: string) => {
    await press("Add");
    await goTo(type);
    await keyboard.press("Enter");
    assert.equal(await focused(page), "Label");
    await keyboard.type(label);
  };
  await takeOff("Auto cycles");
  await takeOff("Teleop cycles");
  for (const label of FUEL) {
    await add("Counter", label);
    await keyboard.press("Escape"); // back to the question, and to the button below it
  }
  await press("Finish", true);
  await takeOff("Defense rank");
  await goTo("Add a question");
  for (const [type, label] of MORE) {
    await add(type, label);
    if (type === "Choice") {
      await keyboard.press("Enter");
      for (const level of LEVELS) {
        await keyboard.type(level);
        await keyboard.press("Enter");
      }
    }
    await keyboard.press("Escape");
  }
  await isNewGame();
});

test("a question is added below the picked one, waits for its words, and Undo takes it away again", async () => {
  const page = await begin(here, "match");
  await turnTo(page, "Finish");
  await pick(page, "Driver rank");
  await button(page, "Add below Driver rank").click();
  assert.deepEqual(await page.locator(".panel li b").allTextContents(), [...QUESTIONS, "Heading", "Note"]);
  await inPanel(page, /^Rating/).click();
  assert.equal(await focused(page), "Label");
  assert.equal(await box(page, "Label").getAttribute("placeholder"), "New rating");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "New rating", "Defense rank", "Comments"]);
  await page.keyboard.type("Speed");
  await page.getByText("Becomes the column speed. The name locks when you publish.").waitFor();
  await button(page, "Undo").click();
  assert.equal(await box(page, "Label").inputValue(), "");
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  await page.getByRole("heading", { name: "Match", exact: true }).waitFor();
});

/* ---------- what is missing ---------- */

test("the list of what keeps it from going live leads to the box where it is put right", async () => {
  const [match, finish] = ((await designFile(here.db, "match"))!.doc as FormDoc).pages.map(page => page.id) as [string, string];
  const page = await begin(here, "match", [
    { do: "add", value: { id: "q_nameless", type: "counter", label: "", width: "full", set: {} }, home: match, after: null },
    { do: "add", value: { id: "q_climb", type: "choice", label: "Climb", width: "full", set: {}, options: [{ id: "o_high", label: "High" }] }, home: finish, after: null },
    { do: "add", value: { id: "q_side", type: "choice", label: "Side", width: "full", set: {}, options: [{ id: "o_left", label: "Left" }, { id: "o_none", label: "" }] }, home: finish, after: null },
    { do: "add", value: { id: "p_empty", title: "", items: [] }, home: "", after: finish },
    { do: "set", part: "", key: "title", to: "" },
  ]);
  for (const [says, place, words] of [
    ["The form has no title", "Title", ""], ["A counter has no label", "Label", ""], ["Climb needs at least two options", "Add an option", ""],
    ["Side has an option without a name", "Option 2", ""], ["A page has no name", "Page 3", ""],
  ] as const) {
    await inPanel(page, says).click();
    await page.waitForFunction(() => document.activeElement?.matches(".panel [aria-invalid=true]"));
    assert.deepEqual([await focused(page), await page.evaluate(() => (document.activeElement as HTMLInputElement).value)], [place, words], says);
    if (place !== "Title" && place !== "Page 3") await button(page, "Close").click();
  }

  const [tile] = ((await designFile(here.db, "team"))!.doc as PageDoc).items;
  const screen = await begin(here, "team", [{ do: "set", part: tile!.id, key: "set.question", to: null }]);
  await inPanel(screen, "Big number: Question is not picked yet").click();
  await screen.waitForFunction(() => document.activeElement?.matches("select"));
  assert.equal(await focused(screen), "Question");
});

test("a new form says that it asks nothing, and this leads to the first question", async () => {
  const page = await begin(here, "match"), slug = await page.evaluate(async () => {
    const doc = { kind: "form", title: "Practice", about: "robot", pages: [{ id: "p_first", title: "Practice", items: [] }] };
    const answer = await fetch("/api/admin/designs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc }) });
    return (await answer.json()).slug as string;
  });
  await page.goto(new URL("/edit/" + slug, page.url()).href);
  await button(page, "One team in the pits, One report is about").click();
  assert.equal(await page.getByText("Pick a question to change it.").count(), 0, "there is none");
  await inPanel(page, "The form asks nothing").click();
  await inPanel(page, /^Text/).click();
  await page.keyboard.type("Notes");
  const { doc, stops } = await draftOn(slug, doc => outline(doc).join() === "Practice: text Notes");
  assert.deepEqual([doc.about, stops], ["team", []]);
});

/* ---------- what comes back ---------- */

/** The list under Taken off: "Driver rank 36 answers Bring back". */
async function takenOff(page: Page): Promise<string[]> {
  await page.getByRole("heading", { name: "Taken off" }).waitFor();
  return page.locator(".panel .gone").evaluateAll(lines => (lines as HTMLElement[]).map(line => line.innerText.replace(/\s+/g, " ").trim()));
}

test("a question and an option that were taken off come back with their old answers, also the next day", async () => {
  const live = (await designFile(here.db, "match"))!.doc as FormDoc, driver = live.pages[1]!.items[0]!;
  const page = await begin(here, "match", [{ do: "remove", part: driver.id }]);
  assert.deepEqual(await takenOff(page), ["Driver rank 36 answers Bring back"]);
  await button(page, "Bring back Driver rank").click();
  assert.deepEqual(await itemsOn(page), ["Defense rank", "Comments", "Driver rank"], "the first page has big buttons, so it goes to the next one");
  await page.getByText("Column driver_rank, number, 36 answers. The name never changes.").waitFor();
  assert.deepEqual(partIn((await draftOn("match", doc => itemsOf(doc).length === 6)).doc, driver.id)!.part, driver);

  await page.goto(new URL("/edit/pit", page.url()).href);
  await pick(page, "Programming language");
  await button(page, "Remove Python").click();
  assert.equal(await focused(page), "Options", "the button is gone, so the keyboard stands on the title of the list");
  const [remove, close] = await Promise.all(["Remove C++", "Close"].map(name => inPanel(page, name).locator("path").getAttribute("d")));
  assert.notEqual(remove, close, "nobody takes one for the other");
  await page.getByText("No longer offered: Python").waitFor();
  await box(page, "Add an option").fill("python ");
  await page.keyboard.press("Enter");
  assert.equal(await page.getByText("No longer offered").count(), 0, "typed again it is the same one");
  await button(page, "Remove Java").click();
  await button(page, "Bring back Java").click();
  const before = (await designFile(here.db, "pit"))!.doc as FormDoc, ids = (doc: FormDoc) => itemsOf(doc)[0]!.options!.map(({ id, label }) => label + " " + id).sort();
  await draftOn("pit", doc => ids(doc).join() === ids(before).join());
});

test("what was taken off last comes first, and what a report is about can only be read after the first publish", async () => {
  const [red, blue] = questionsOf((await designFile(here.db, "ranking"))!.doc as FormDoc);
  await publishNow(here, "ranking", (doc: FormDoc) => replay(doc, [{ do: "remove", part: red!.id }]));
  const page = await begin(here, "ranking", [{ do: "remove", part: blue!.id }]);
  assert.deepEqual(await takenOff(page), ["Blue alliance 0 answers Bring back", "Red alliance 0 answers Bring back"]);
  await page.getByText("One report is about a whole match. That never changes.").waitFor();
  assert.equal(await page.locator(".panel .segments").getByText("A whole match").count(), 0);
});

test("a screen reader hears what a list has done, and every button in the panel has a name of its own", async () => {
  const page = await begin(here, "pit"), said = page.locator(".editor > [role=status]");
  await pick(page, "Programming language");
  await box(page, "Add an option").fill("Rust");
  await page.keyboard.press("Enter");
  assert.equal(await said.textContent(), "Rust is added");
  await button(page, "Move C++ up").click();
  assert.equal(await said.textContent(), "C++ is now 1 of 5");
  await button(page, "Remove Java").click();
  await said.getByText("Java is removed").waitFor({ state: "attached" });
  const names = await page.locator(".panel").getByRole("button").evaluateAll(all => all.map(one => one.getAttribute("aria-label") ?? one.textContent!.trim()));
  assert.ok(names.length > 15 && names.every(Boolean), names.join(" | "));
  assert.deepEqual(names.filter((name, n) => names.indexOf(name) < n), []);
});

test("what keeps it from going live ends with one period, whoever has written the sentence", async () => {
  const page = await begin(here, "match", [{ do: "set", part: TELEOP_ID, key: "label", to: LONG + " " + LONG }]);
  await page.locator(".hit").nth(1).click();
  const [note] = await page.locator(".panel .note", { hasText: "too long" }).allInnerTexts();
  assert.match(note!, /[^.]\.$/);
});

test("new words on something that was asked before say what Publish will ask", async () => {
  const page = await begin(here, "match"), note = page.locator(".panel .now");
  await turnTo(page, "Finish");
  await pick(page, "Driver rank");
  await box(page, "Word at 5").fill("Great");
  assert.equal(await note.textContent(), "This question has 36 saved answers. At Publish you say if it is still the same question.");
  await box(page, "Label").fill("Driving");
  assert.equal(await note.count(), 1);
  await page.goto(new URL("/edit/pit", page.url()).href);
  await pick(page, "Programming language");
  await box(page, "Option 1").fill("Kotlin");
  assert.equal(await note.textContent(), "Java is Kotlin now. At Publish you say if it still means the same.");
});

/* ---------- what is locked ---------- */

test("a setting that is locked opens when the question is started again, and the old one keeps its answers", async () => {
  const page = await begin(here, "pit"), many = button(page, "Yes, Allow more than one");
  await pick(page, "Programming language");
  await page.getByText("Allow more than one: No").waitFor();
  assert.equal(await many.count(), 0);
  await button(page, "Start it again").click();
  await many.click();
  assert.deepEqual((await itemsOn(page)).slice(0, 2), ["Programming language", "Robot height"]);
  const { doc, stops } = await draftOn("pit", doc => itemsOf(doc)[0]!.set.many === true), [fresh] = itemsOf(doc);
  assert.deepEqual([fresh!.options!.map(option => option.label), stops], [["Java", "C++", "Python", "LabVIEW"], []]);
  await button(page, "Close").click();
  assert.deepEqual(await takenOff(page), ["Programming language 0 answers Bring back"]);
});

test("another type says what happens to the answers, and a page with big buttons offers only what fits there", async () => {
  const page = await begin(here, "match"), offers = () => page.locator(".panel li b").allTextContents();
  await pick(page, "Auto cycles");
  await button(page, "Change type").click();
  await page.getByText("This page has big buttons, so it takes counters and yes or no.").waitFor();
  assert.deepEqual(await offers(), [...widgets.values()].filter(({ big, name }) => big && name !== "Counter").map(({ name }) => name));
  assert.equal(await page.getByText("Everything else goes on another page").count(), 0, "the question stays on this one");
  await page.waitForTimeout(100); // right after a menu has come up no click counts
  await button(page, "Close").click();
  await button(page, "Change type").waitFor();
  await turnTo(page, "Finish");
  await pick(page, "Driver rank");
  await button(page, "Change type").click();
  await page.getByText(/^This question has 36 saved answers, and they cannot turn into another type\./).waitFor();
  assert.deepEqual(await offers(), QUESTIONS.filter(name => name !== "Rating"));
  const group = (await spokenOn(page)).find(({ role, name }) => role === "group" && name === "Other types")!;
  assert.match(group.description, /^This question has 36 saved answers/, "a screen reader reads it before the first of them");
  await inPanel(page, /^Choice/).click();
  assert.deepEqual([await box(page, "Label").inputValue(), await box(page, "Extra button").inputValue()], ["Driver rank", "Can’t tell"]);
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
});

test("a page with big buttons says where everything else goes, and leads there", async () => {
  const page = await begin(here, "match", [], PHONE);
  await button(page, "Add a question").tap();
  await page.getByText("Everything else goes on another page, such as Finish.").waitFor();
  await inPanel(page, "Go to Finish").tap();
  assert.match(await focused(page), /^Counter/, "the button is gone, so the keyboard stands on the first of the others");
  await inPanel(page, /^Choice/).tap();
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments", "New choice"]);
});

test("Remove stands in the panel in words too, and does the same as the picture among the tools", async () => {
  const page = await begin(here, "match", [], PHONE);
  await turnTo(page, "Finish");
  await itemOn(page, "Driver rank").tap();
  const remove = inPanel(page, "Remove Driver rank"), drawn = (place: Locator) => place.locator("path").getAttribute("d");
  assert.equal((await remove.innerText()).trim(), "Remove");
  assert.equal(await drawn(remove), await drawn(button(page, "Remove")), "one action has one picture");
  await remove.tap();
  assert.deepEqual([await itemsOn(page), await page.locator(".panel").isVisible()], [["Defense rank", "Comments"], false]);
  assert.equal(await page.locator(".editor > [role=status]").textContent(), "Driver rank is taken off. Undo brings it back.");
  assert.equal(await focused(page), "Edit Defense rank, Rating", "the one beside it, and it is not picked");
});

test("a question of a type that this app does not know can only be removed", async () => {
  const { id: home } = ((await designFile(here.db, "match"))!.doc as FormDoc).pages[1]!;
  const strange: Item = { id: "q_tank", type: "slider", label: "Fuel in the tank", width: "full", set: {} };
  const page = await begin(here, "match", [{ do: "add", value: strange, home, after: null }]);
  await inPanel(page, /^Fuel in the tank/).click(); // it is what keeps the form from going live
  await page.locator(".panel").getByText("This app does not know the type slider. Update the app, or remove this part.").waitFor();
  assert.equal(await inPanel(page, /./).count(), 2, "the other one closes the panel");
  assert.deepEqual(await itemsOn(page), ["Fuel in the tank", "Driver rank", "Defense rank", "Comments"]);
  await inPanel(page, "Remove Fuel in the tank").click();
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
});

/** The pages of admins do not wait for half a second in a test, see stage.ts. Here they do. */
const withRests = (page: Page): Promise<void> => page.evaluate(() => {
  const short = window.setTimeout;
  window.setTimeout = ((work: () => void, ms?: number) => short(work, ms === 500 ? 501 : ms)) as typeof setTimeout;
});

test("a double tap takes out one option, adds one question, and never presses what comes up under the finger", async () => {
  for (const options of [PHONE, LAPTOP]) {
    const page = await begin(here, "pit", [], options);
    await withRests(page);
    await itemOn(page, "Programming language").click();
    await doubleTap(button(page, "Remove C++"));
    const names = page.locator(".panel .names textarea").evaluateAll(all => all.map(one => (one as HTMLTextAreaElement).value));
    assert.deepEqual(await names, ["Java", "Python", "LabVIEW"]);
    await page.waitForTimeout(550);
    await button(page, "Add below Programming language").click();
    await page.waitForTimeout(550);
    await doubleTap(inPanel(page, /^Team ranking/));
    const { doc } = await draftOn("pit", doc => itemsOf(doc).some(({ type }) => type === "ranking")), [, fresh] = itemsOf(doc);
    assert.deepEqual([fresh!.type, fresh!.width, fresh!.set], ["ranking", "full", {}]);
  }
});

test("whoever knows the menu can press the next thing at once, because it is at another place", async () => {
  const page = await begin(here, "pit");
  await withRests(page);
  await itemOn(page, "Programming language").click();
  await page.evaluate(() => new Promise<void>(done => { // both in the page, because a busy computer can need a second between two clicks
    const click = (button: Element) => {
      const { x, y } = button.getBoundingClientRect(), how = { bubbles: true, cancelable: true, detail: 1 };
      button.dispatchEvent(new MouseEvent("click", { ...how, clientX: x + 5, clientY: y + 5 }));
    };
    click(document.querySelector(".plus")!);
    setTimeout(() => {
      click([...document.querySelectorAll(".panel li button")].find(one => one.textContent!.trim().startsWith("Rating"))!);
      done();
    }, 200);
  }));
  await draftOn("pit", doc => itemsOf(doc)[1]!.type === "rating");
});

test("a full page with big buttons takes no more, and says so", async () => {
  const [match] = ((await designFile(here.db, "match"))!.doc as FormDoc).pages;
  const more = (n: number): Edit =>
    ({ do: "add", value: { id: "q_more_" + n, type: "counter", label: "More " + n, width: "full", set: {} }, home: match!.id, after: null });
  const page = await begin(here, "match", [1, 2, 3, 4].map(more));
  await pick(page, "Broke down?");
  await button(page, "Add below Broke down?").click();
  await change(here, "match", [more(5)], "Priya");
  await askNow(page);
  await page.getByText("Eight big buttons are the most that fit on a phone.").waitFor();
});

/* ---------- pages ---------- */

test("pages are typed, sorted and removed, and their questions move or go along", async () => {
  const page = await begin(here, "match"), pages = () => page.locator(".canvas .tabs button").allTextContents();
  await box(page, "Add a page").fill("Endgame");
  await page.keyboard.press("Enter");
  await box(page, "Page 2").fill("After the match");
  assert.deepEqual(await pages(), ["Match", "After the match", "Endgame"]);
  await page.getByRole("heading", { name: "This page: After the match" }).waitFor(); // whoever types its name sees the page
  await button(page, "Move Endgame up").click();
  assert.deepEqual(await pages(), ["Match", "Endgame", "After the match"]);
  assert.equal(await focused(page), "Move Endgame up");

  await button(page, "Remove After the match").click();
  await page.getByText("After the match has 3 questions.").waitFor();
  await button(page, "Move its 3 questions to Endgame").click();
  assert.deepEqual([await pages(), await itemsOn(page), await focused(page)], [["Match", "Endgame"], ["Driver rank", "Defense rank", "Comments"], "Pages"]);
  await button(page, "Remove Endgame").click();
  assert.deepEqual(await page.locator(".panel .card button").allTextContents().then(all => all.map(words => words.trim())), ["Take them off as well", "Keep the page"], "a text cannot stand among big buttons");
  await button(page, "Keep the page").click();
  assert.equal(await focused(page), "Pages");
  await button(page, "Remove Endgame").click();
  await button(page, "Take them off as well").click();
  assert.equal(await page.locator(".canvas .tabs").count(), 0);
  assert.equal(await button(page, "Remove Match").getAttribute("aria-disabled"), "true", "a form always has a page");
  assert.deepEqual(await takenOff(page), ["Driver rank 36 answers Bring back", "Defense rank 36 answers Bring back", "Comments 36 answers Bring back"]);
  await button(page, "Undo").click();
  assert.deepEqual(await pages(), ["Match", "Endgame"]);
});

test("with the Tab key somebody gets past the names of all pages to the switch of the open one", async () => {
  const page = await begin(here, "match");
  await page.locator(".canvas .tabs button").first().focus();
  for (let n = 0; n < 40 && await focused(page) !== "Yes, Big buttons"; n++) await page.keyboard.press("Tab");
  assert.equal(await focused(page), "Yes, Big buttons");
  await page.getByRole("heading", { name: "This page: Match" }).waitFor();
  const big = (await spokenOn(page)).find(({ role, name }) => role === "group" && name === "Big buttons")!;
  assert.match(big.description, /^Every question is one large button/);
  await box(page, "Page 2").click();
  await page.getByRole("heading", { name: "This page: Finish" }).waitFor();
});

test("big buttons are switched on where they fit, and else it says why not", async () => {
  const page = await begin(here, "match"), big = (is: "No" | "Yes") => button(page, is + ", Big buttons");
  await big("No").click();
  await page.locator(".canvas .page:not(.big)").waitFor();
  await big("Yes").click();
  await page.locator(".canvas .page.big").waitFor();
  await turnTo(page, "Finish");
  await page.getByText("Big buttons are only for counters and yes or no. Move everything else to another page first.").waitFor();
  assert.equal(await big("Yes").count(), 0);
});

/* ---------- other people, and fingers ---------- */

test("when somebody else takes off what is open, the panel says who did it, and nothing that was typed lands elsewhere", async () => {
  const page = await begin(here, "match", [], PHONE), before = (await designFile(here.db, "match"))!.doc as FormDoc;
  const [driver, defense] = before.pages[1]!.items;
  await turnTo(page, "Finish");
  await itemOn(page, "Driver rank").tap();
  await box(page, "Label").tap();
  await change(here, "match", [{ do: "remove", part: driver!.id }], "Priya");
  await page.keyboard.type(" ");
  await page.locator(".panel").getByText("Priya has taken off what was open here.").waitFor();
  assert.deepEqual(await itemsOn(page), ["Defense rank", "Comments"]);
  await itemOn(page, "Defense rank").tap();
  assert.equal(await box(page, "Label").inputValue(), "Defense rank");
  assert.deepEqual(partIn((await draftOn("match", doc => itemsOf(doc).length === 5)).doc, defense!.id)!.part, defense);

  await button(page, "Change type").tap(); // the same while another type is picked for it
  await change(here, "match", [{ do: "remove", part: defense!.id }], "Theo");
  await askNow(page);
  await page.locator(".panel").getByText("Theo has taken off what was open here.").waitFor();
});

test("while options are typed one after the other, the box for the next one stays in sight above the keyboard of the phone", async () => {
  const page = await begin(here, "pit", [], SMALL), next = box(page, "Add an option");
  await itemOn(page, "Programming language").tap();
  await next.tap();
  await page.setViewportSize({ width: 360, height: 360 }); // the keyboard has come up
  for (const word of ["Rust", "Go", "Kotlin"]) {
    await page.keyboard.type(word);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => {
      const [panel, box] = [".panel", ".panel [placeholder='Add an option']"].map(place => document.querySelector(place)!.getBoundingClientRect());
      return box!.top > panel!.top + 42 && box!.bottom <= panel!.bottom;
    }, null, { timeout: 5000 });
  }
});

test("on a phone the panel lies over the picked question, however tall that is", async () => {
  const finish = ((await designFile(here.db, "match"))!.doc as FormDoc).pages[1]!.id;
  const options = Array.from({ length: 14 }, (_, n) => ({ id: "o_" + n, label: "One more of the many things a robot can do " + n }));
  const tall: Item = { id: "q_tall", type: "choice", label: "Tall", width: "full", set: {}, options };
  const page = await begin(here, "match", [{ do: "add", value: tall, home: finish, after: null }], SMALL);
  await turnTo(page, "Finish");
  await itemOn(page, "Tall").tap();
  await box(page, "Option 1").waitFor();
  const isOnTop = await page.locator(".panel").evaluate(panel => {
    const { left, width, top, height } = panel.getBoundingClientRect();
    return [0.1, 0.5, 0.9].every(share => panel.contains(document.elementFromPoint(left + width / 2, top + height * share)));
  });
  assert.ok(isOnTop);
});

test("a word that still stands in the box for a new option goes to its own question, also when another one is picked at once", async () => {
  const page = await begin(here, "pit"), brands = page.locator('[data-question="q_8707f10ca50f"]');
  await pick(page, "Programming language");
  await box(page, "Add an option").fill("Rust");
  await itemOn(page, "Battery brand").evaluate((item: HTMLElement) => { // quicker than any person
    item.focus();
    item.click();
  });
  await page.locator(".canvas").getByText("Rust").waitFor();
  await box(page, "Option 6").waitFor();
  assert.equal(await brands.getByText("Rust").count(), 0);
  await box(page, "Add an option").fill("Yuasa");
  await page.keyboard.press("Escape");
  await brands.getByText("Yuasa").waitFor();
});

test("a question that somebody else has moved to another page is changed there", async () => {
  const page = await begin(here, "match"), [match, finish] = ((await designFile(here.db, "match"))!.doc as FormDoc).pages;
  await pick(page, "Auto cycles");
  await change(here, "match", [{ do: "move", part: match!.items[0]!.id, home: finish!.id, after: null }], "Priya");
  await box(page, "Label").fill("Auto");
  await page.waitForFunction(() => /Finish/.test(document.querySelector<HTMLSelectElement>(".panel select")!.selectedOptions[0]!.textContent!));
  await box(page, "Second button adds").fill("5");
  const { doc } = await draftOn("match", doc => itemsOf(doc).some(item => item.set.jump === 5));
  assert.deepEqual(outline(doc)[1], "Finish: counter Auto, rating Driver rank, rating Defense rank, text Comments");
});

test("a button is hit although leaving a box makes the panel longer", async () => {
  for (const options of [LAPTOP, SMALL]) {
    const page = await begin(here, "pit", [], options), press = (place: Locator) => (options === SMALL ? place.tap() : place.click({ delay: 80 }));
    await press(itemOn(page, "Programming language"));
    await box(page, "Add an option").fill("Rust");
    await press(button(page, "1/2, Width"));
    assert.deepEqual([await box(page, "Option 5").inputValue(), await button(page, "1/2, Width").getAttribute("aria-pressed")], ["Rust", "true"]);
    await turnTo(page, "Photos");
    await press(itemOn(page, "Drivetrain"));
    await box(page, "Most photos").fill("0");
    await press(button(page, "Full, Width"));
    await page.getByText("Must be 1 to 10.").waitFor();
    assert.equal(await button(page, "Full, Width").getAttribute("aria-pressed"), "true");
  }
});

/* ---------- everything can be read and hit ---------- */

const END = "After the match, before the next one begins";
/** Only the panel is measured. What stands beside it has tests of its own. */
const ONLY_PANEL = "body *:not(:has(.panel), .panel, .panel *) { display: none !important }";

/** Every panel there is, with the longest words, and with everything open that can be open. on: the page of the form where it stands. */
const STATES: { slug: string; name: string; on?: string; open: (page: Page) => Promise<void> }[] = [
  {
    slug: "match", name: "the whole form", on: "New page",
    async open(page) {
      await button(page, "Form").click();
      await button(page, "Remove Page 3").click();
      await page.getByText("Page 3 has 2 questions.").waitFor();
    },
  },
  { slug: "match", name: "a choice with everything", on: "New page", open: page => pick(page, "Side") },
  {
    slug: "match", name: "a wrong number", on: "New page",
    async open(page) {
      await pick(page, "Shots");
      await box(page, "Most photos").fill("99");
      await box(page, "Most photos").blur();
      await page.getByText("Must be 1 to 10.").waitFor();
    },
  },
  { slug: "match", name: "what can be added", on: "New page", open: page => button(page, "Add a question").click() },
  {
    slug: "match", name: "another type", on: END,
    async open(page) {
      await pick(page, LONG);
      await button(page, "Change type").click();
    },
  },
  { slug: "pit", name: "a lock", open: page => pick(page, "Programming language") },
  { slug: "team", name: "a tile", open: page => pick(page, LONG) },
  {
    slug: "teams", name: "the columns of the table",
    async open(page) {
      await pick(page, "All teams");
      for (let n = 1; n < 6; n++) await box(page, "Add a question, Columns").selectOption({ index: n });
    },
  },
  { slug: "teams", name: "the whole screen", open: page => button(page, "Screen").click() },
];

async function beginWithLongWords(): Promise<Page> {
  const [match, finish] = ((await designFile(here.db, "match"))!.doc as FormDoc).pages, driver = finish!.items[0]!;
  const option = (n: number) => ({ id: "o_" + n, label: n ? "Level " + n : "Did not climb and did not even try to reach the bar" });
  const page = await begin(here, "match", [
    { do: "set", part: driver.id, key: "label", to: LONG }, { do: "remove", part: finish!.items[1]!.id }, { do: "remove", part: match!.items[0]!.id },
    { do: "set", part: finish!.id, key: "title", to: END },
    { do: "add", value: { id: "p_more", title: "", items: [] }, home: "", after: finish!.id },
    { do: "add", value: { id: "q_side", type: "choice", label: "Side", help: LONG, width: "third", set: { extra: "Can’t tell" }, options: [0, 1, 2, 3].map(option) }, home: "p_more", after: null },
    { do: "add", value: { id: "q_shots", type: "photo", label: "Shots", width: "half", set: {} }, home: "p_more", after: "q_side" },
  ], { viewport: PHONE.viewport });
  await change(here, "team", [{ do: "set", part: ((await designFile(here.db, "team"))!.doc as PageDoc).items[0]!.id, key: "label", to: LONG }]);
  return page;
}

for (const [look, doc] of Object.entries(looks))
  test("in the look " + look + " everything in the panel is big enough, readable and in its place, from 360 px on and with large letters", async () => {
    await publishNow(here, "look", () => doc);
    const page = await beginWithLongWords(), panel = page.locator(".panel");
    for (const { slug, name, on, open } of STATES) {
      await openEditor(page, slug);
      if (on) await turnTo(page, on);
      await open(page);
      await page.addStyleTag({ content: ONLY_PANEL });
      for (const [width, height] of [[1280, 800], [390, 844], [360, 640]] as const) for (const letters of ["100%", "150%", "200%"]) {
        await resize(page, width, height, letters);
        assert.ok(await panel.isVisible());
        assert.deepEqual([...await faultsOn(page), ...await brokenIn(page, ".panel")], [], [name, width, letters].join(", "));
      }
      await resize(page, PHONE.viewport.width, PHONE.viewport.height);
    }
  });
