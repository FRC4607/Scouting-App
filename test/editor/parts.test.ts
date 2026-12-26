// What the buttons of the editor do to a form or a screen, without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  add, bringBack, canTake, changeType, copy, heirOf, missingFrom, moveBy, newForm, newItem, newPage, optionFrom, optionsGone, placeFor, placeIn, removePage,
  showQuestion, startAnew, toPage, whyNotBig, type Action,
} from "../../src/app/editor/parts.ts";
import { checkDoc } from "../../src/shared/check.ts";
import { partIn, replay, type Edit } from "../../src/shared/draft.ts";
import { askedIn, itemsOf } from "../../src/shared/form.ts";
import type { Question } from "../../src/shared/results.ts";
import type { Doc, FormDoc, Item, Kind, Option, PageDoc, Version } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import match from "../../src/server/start/match.json" with { type: "json" };

const form = match as FormDoc, [big, small] = form.pages as [FormDoc["pages"][0], FormDoc["pages"][0]];
const [auto, teleop, broke] = big.items as [Item, Item, Item], [driver, defense, comments] = small.items as [Item, Item, Item];
/** A question of some form, as a tile finds it. */
const question = (id: string, kind: Kind = "number", until: number | null = null) =>
  ({ id, ids: [id], kind, until, label: id, about: "robot" }) as unknown as Question;
const labels = (doc: FormDoc) => doc.pages.map(page => page.title + ": " + page.items.map(item => item.label || "?").join(", "));
const after = (made: Action | Edit[], doc = form) => replay(doc, Array.isArray(made) ? made : made.edits) as FormDoc;

test("up and down go one place, and nothing happens at the ends", () => {
  assert.deepEqual(labels(after(moveBy(form, teleop.id, -1)))[0], "Match: Teleop cycles, Auto cycles, Broke down?");
  assert.deepEqual(labels(after(moveBy(form, auto.id, 1)))[0], "Match: Teleop cycles, Auto cycles, Broke down?");
  assert.deepEqual(labels(after(moveBy(form, broke.id, -1)))[0], "Match: Auto cycles, Broke down?, Teleop cycles");
  assert.deepEqual([moveBy(form, auto.id, -1), moveBy(form, broke.id, 1), moveBy(form, "q_gone", 1)], [[], [], []]);
});

test("something new stands below the picked item, or at the end of the open page, and cannot go live without words", () => {
  const fouls = newItem("counter", form, []);
  assert.deepEqual(labels(after([{ do: "add", value: fouls, ...placeFor(form, auto.id, big.id) }]))[0], "Match: Auto cycles, ?, Teleop cycles, Broke down?");
  const next = after([{ do: "add", value: fouls, ...placeFor(form, null, big.id) }]);
  assert.deepEqual(labels(next)[0], "Match: Auto cycles, Teleop cycles, Broke down?, ?");
  assert.deepEqual(checkDoc(next, []), [{ part: fouls.id, says: "A counter has no label" }]);
  assert.deepEqual(newItem("choice", form, []).options, []);
  assert.deepEqual([newItem("counter", form, []).width, newItem("counter", form, [], true).width], ["half", "full"], "big buttons are as wide as the page");
});

test("every widget can be added, and what it begins with is only missing words, options or a question", () => {
  for (const { type, on } of widgets.values()) for (const place of on) {
    const doc = place === "form" ? newForm("Test", "robot") : { kind: "page", title: "Test", about: place, items: [] } as PageDoc;
    const next = replay(doc, [{ do: "add", value: newItem(type, doc, []), ...placeFor(doc, null, doc.kind === "form" ? doc.pages[0]!.id : "") }]);
    const others = checkDoc(next, []).filter(({ says }) => !/has no label|at least two options|is not picked yet|asks nothing/.test(says));
    assert.deepEqual(others, [], type + " on " + place);
  }
});

test("a tile begins with a question that is still asked and that the screen does not show yet", () => {
  const questions = [question("old", "number", 2), question("auto"), question("teleop")], screen: PageDoc = { kind: "page", title: "Team", about: "team", items: [] };
  const first = newItem("stat", screen, questions), second = newItem("stat", { ...screen, items: [first] }, questions);
  const third = newItem("stat", { ...screen, items: [first, second] }, questions);
  assert.deepEqual([first, second, third].map(item => [item.set.question, item.label]), [["auto", ""], ["teleop", ""], ["auto", ""]]);
  assert.deepEqual(["rest", "heading"].map(type => newItem(type, screen, questions).label), ["Everything else", ""], "a heading is there for words of one’s own");
  assert.equal(newItem("comments", screen, questions).set.question, undefined, "it shows all comments until somebody picks a question");
});

test("a copy, another type and the same question anew are new questions in the right place", () => {
  const twin = copy(form, driver.id), next = after(twin), made = partIn(next, twin.id)!.part as Item;
  assert.equal(labels(next)[1], "Finish: Driver rank, Driver rank copy, Defense rank, Comments");
  assert.equal("column" in made, false);
  const other = changeType(form, driver.id, "counter", []), changed = partIn(after(other), other.id)!;
  assert.deepEqual([changed.at, (changed.part as Item).type, (changed.part as Item).label, partIn(after(other), driver.id)], [0, "counter", "Driver rank", null]);
  const again = startAnew(form, defense.id), fresh = partIn(after(again), again.id)!;
  assert.deepEqual([fresh.at, (fresh.part as Item).set, (fresh.part as Item).label], [1, defense.set, "Defense rank"]);
  assert.notEqual(again.id, defense.id);
});

test("another type keeps what both can be told: the extra button of a question, and the question of a tile with its words", () => {
  const choice = after(changeType(form, driver.id, "choice", [])).pages[1]!.items[0]!;
  assert.deepEqual([choice.type, choice.set, choice.options], ["choice", { extra: "Can’t tell" }, []]);

  const questions = [question("auto"), question("teleop"), question("notes", "text")];
  const screen = (tile: Partial<Item>): PageDoc => ({ kind: "page", title: "Team", about: "team", items: [{ id: "t_1", type: "stat", label: "", width: "half", set: {}, ...tile }] });
  const changed = (tile: Partial<Item>, type: string) => {
    const doc = screen(tile), [made] = (replay(doc, changeType(doc, "t_1", type, questions).edits) as PageDoc).items;
    return [made!.type, made!.label, made!.set];
  };
  assert.deepEqual(changed({ label: "Driving", set: { question: "teleop", how: "Median" } }, "bars"), ["bars", "Driving", { question: "teleop", how: "Median" }]);
  assert.deepEqual(changed({ label: "Driving", set: { question: "teleop", how: "Median" } }, "trend"), ["trend", "Driving", { question: "teleop" }]);
  assert.deepEqual(changed({ type: "comments", label: "What scouts wrote", set: { question: "notes" } }, "stat"), ["stat", "", { question: "auto" }], "those words were about another question");
  assert.deepEqual(changed({ type: "comments", label: "What scouts wrote" }, "gallery"), ["gallery", "Photos", {}]);
  assert.deepEqual(changed({ type: "heading", label: "Driving" }, "note"), ["note", "Driving", {}]);
});

test("a tile that shows another question loses its own words, because they would stand above the wrong number", () => {
  const tile: Item = { id: "t_1", type: "comments", label: "Notes of the driver", width: "full", set: { question: "notes" } }, screen: PageDoc = { kind: "page", title: "Team", about: "team", items: [tile] };
  const shown = (question: string | null) => {
    const { label, set } = (replay(screen, showQuestion(tile, "question", question)) as PageDoc).items[0]!;
    return [label, set];
  };
  assert.deepEqual(shown("other"), ["", { question: "other" }]);
  assert.deepEqual(shown(null), ["Comments", {}], "with all comments there is no question whose words it could have");
});

test("an option that was offered before comes back as the same one and to its old place, also when somebody types it again", () => {
  const climb: Item = { id: "q_climb", type: "choice", label: "Climb", width: "full", set: {}, options: ["None", "Level 1", "Level 2"].map((label, n) => ({ id: "o_" + n, label })) };
  const first: FormDoc = { kind: "form", title: "Match", about: "robot", pages: [{ ...newPage("Finish"), items: [climb] }] };
  const asked = askedIn([{ number: 1, doc: first } as Version<FormDoc>]), now = replay(first, [{ do: "remove", part: "o_1" }]), item = partIn(now, "q_climb")!.part as Item;
  const gone = optionsGone(item, asked), typed = (label: string) => optionFrom(label, gone);
  assert.deepEqual(gone, [{ id: "o_1", label: "Level 1" }]);
  assert.deepEqual([typed("level 1").id, typed("Level 3").label, optionsGone(climb, asked), optionsGone({ ...climb, id: "q_new" }, asked)], ["o_1", "Level 3", [], []]);
  const after = (label: string) => replay(now, add(typed(label), placeIn(item, typed(label), asked)).edits);
  const labels = (doc: Doc) => (partIn(doc, "q_climb")!.part as Item).options!.map(option => option.label).join();
  assert.equal(labels(after("Level 1")), "None,Level 1,Level 2", "a table sorts by this list");
  assert.equal(labels(after("Level 3")), "None,Level 2,Level 3", "a new one comes last");
  const [none, one, two] = climb.options!;
  const back = (option: Option, ...left: Option[]) => placeIn({ ...climb, options: left }, option, asked).after;
  assert.deepEqual([back(none!, one!, two!), back(two!, none!), back(one!, two!), back(one!)], [null, "o_0", null, null]);
  assert.equal(labels(replay(now, moveBy(now, "o_2", -1))), "Level 2,None", "options are sorted like questions");
});

test("a page says why it cannot have big buttons", () => {
  const counters = (count: number) => ({ ...big, items: Array.from({ length: count }, () => newItem("counter", form, [])) });
  assert.deepEqual([whyNotBig(big), whyNotBig(counters(8)), whyNotBig(newPage())], ["", "", ""]);
  assert.match(whyNotBig(small), /^Big buttons are only for counters and yes or no\./);
  assert.match(whyNotBig(counters(9)), /^Only 8 big buttons fit on a phone, and this page has 9 questions\.$/);
});

test("a page with big buttons takes only what can stand there", () => {
  assert.deepEqual([canTake(big, ["counter"]), canTake(big, ["text"]), canTake(big, Array(5).fill("yesno")), canTake(big, Array(6).fill("yesno")), canTake(small, ["text"])], [true, false, true, false, true]);
});

test("a page that is removed leaves its questions to the page before it, when they fit there", () => {
  assert.equal(heirOf(form, small.id), null, "a text cannot stand among big buttons");
  const third = newPage("End"), longer = after([{ do: "add", value: third, home: "", after: small.id }]);
  const filled = after(toPage(longer.pages[2]!, comments.id), longer), heir = heirOf(filled, third.id)!;
  assert.deepEqual(labels(filled), ["Match: Auto cycles, Teleop cycles, Broke down?", "Finish: Driver rank, Defense rank", "End: Comments"]);
  assert.deepEqual(labels(after(removePage(filled, third.id, heir), filled)), labels(form));
  assert.deepEqual(labels(after(removePage(form, small.id, null))), ["Match: Auto cycles, Teleop cycles, Broke down?"]);
  assert.equal(heirOf(longer, big.id)!.id, small.id, "the first page has none before it, so the next one takes them");
});

test("what was taken off comes back under its old id, onto a page that can take it", () => {
  const without = after([{ do: "remove", part: driver.id }, { do: "remove", part: auto.id }]), gone = missingFrom(without, itemsOf(form));
  assert.deepEqual(gone, [auto, driver]);
  assert.equal(labels(after(bringBack(without, driver, big.id), without))[1], "Finish: Defense rank, Comments, Driver rank");
  assert.equal(labels(after(bringBack(without, auto, big.id), without))[0], "Match: Teleop cycles, Broke down?, Auto cycles");
});
