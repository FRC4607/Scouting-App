// The rules about forms: what can be published, which answers fit, and what a change does to answers that are saved already.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { changesOf, reworded } from "../../src/shared/changes.ts";
import { checkDoc } from "../../src/shared/check.ts";
import {
  askedIn, checkAnswer, checkAnswers, itemsOf, missing, nameColumns, nameOf, questionsOf, startAnswers,
} from "../../src/shared/form.ts";
import { scaleOf, type Question } from "../../src/shared/results.ts";
import { hashOf } from "../../src/shared/text.ts";
import type { FormDoc, Item, Version } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import { defineWidget, type Widget } from "../../src/widgets/widget.ts";

const start = (name: string) => JSON.parse(readFileSync("src/server/start/" + name + ".json", "utf8")) as FormDoc;
const version = (doc: FormDoc, number: number): Version<FormDoc> => ({ id: "v_" + number, design: "d", number, doc, hash: "", needs: [], note: "", by: "Sam", at: "" });
const find = (doc: FormDoc, column: string): Item => itemsOf(doc).find(i => i.column === column)!;

const says = (stops: ReturnType<typeof checkDoc>) => stops.map(stop => stop.says).join();

test("the three starting forms can be published and keep their old column names", () => {
  for (const [name, columns] of [["match", 6], ["pit", 34], ["ranking", 2]] as const) {
    const doc = start(name);
    assert.deepEqual(checkDoc(doc, []), [], name);
    assert.equal(questionsOf(doc).length, columns, name);
    assert.deepEqual(questionsOf(nameColumns(doc, [])).map(i => i.column), questionsOf(doc).map(i => i.column), name);
  }
});

test("a fresh match report starts with counts at 0, a big yes or no at No and the rest empty", () => {
  const doc = start("match"), a = startAnswers(doc);
  assert.deepEqual(Object.fromEntries(questionsOf(doc).map(i => [i.column, a[i.id]])), { auto_cycles: 0, teleop_cycles: 0, breakdown: false, driver_rank: null, defense_rank: null, comments: null });
  assert.equal(startAnswers(start("pit"))[find(start("pit"), "bump").id], null, "a pit question nobody answered is not a No");
});

test("every widget that stores something has a sample answer, and accepts it", () => {
  for (const { type, kind, sample } of widgets.values()) {
    const item: Item = { id: "q_1", type, label: type, width: "full", set: {}, options: [{ id: "o_1", label: "One" }] };
    if (kind) assert.equal(checkAnswer(item, sample!(item)), null, type);
  }
});

test("a rename keeps the column, asks a person, and says so", () => {
  const v1 = start("match"), asked = askedIn([version(v1, 1)]), v2 = structuredClone(v1);
  find(v2, "driver_rank").label = "Driver skill";
  assert.deepEqual(reworded(v2, asked).map(r => [r.was, r.now]), [["Driver rank", "Driver skill"]]);
  assert.deepEqual(changesOf(v1, v2, asked, { [find(v1, "driver_rank").id]: 74 }), [{ what: "Renamed", about: "Driver rank is now Driver skill", data: "Same column, with its 74 saved answers." }]);
  assert.equal(find(nameColumns(v2, asked), "driver_rank").label, "Driver skill");
});

test("an extra button that comes back with other words asks whether old answers may get them, also a version later", () => {
  const start1 = start("match"), driver = find(start1, "driver_rank"), docs = ["Can’t tell", "", "Did not drive"].map(extra => {
    const doc = structuredClone(start1);
    find(doc, "driver_rank").set = { ...driver.set, extra };
    return doc;
  }) as [FormDoc, FormDoc, FormDoc];
  const asked = askedIn([version(docs[0], 1), version(docs[1], 2)]);
  const asks = (doc: FormDoc) => reworded(doc, asked).map(({ was, now }) => [was, now]);
  const [was, now] = ["Can’t tell", "Did not drive"].map(extra => "Driver rank (1 is Worst, 5 is Best, " + extra + ")");
  assert.deepEqual(asks(docs[2]), [[was, now]]);
  assert.deepEqual([asks(docs[1]), asks(docs[0])], [[], []], "nothing is asked without a button or when it is the old one again");
  assert.equal(reworded(docs[1], askedIn([version(docs[0], 1)])).length, 1, "taking it off asks as before");
});

test("new words of any widget are named, in the way its settings say", () => {
  const says = (word: string, set: Item["set"]) => set.most + " is " + word;
  const scale = defineWidget({
    type: "made-up scale", name: "Scale", hint: "", icon: "bars", kind: "number", on: ["form"], minWidth: 200, sample: () => 2,
    settings: [
      { id: "most", label: "Highest number", is: "number", start: 10, effect: "fixed" },
      { id: "middle", label: "In the middle", is: "text", start: "", effect: "words" },
      { id: "top", label: "At the top", is: "text", start: "", effect: "words", says },
    ],
  });
  const all = widgets as Map<string, Widget>;
  all.set(scale.type, scale as unknown as Widget);
  const doc = (middle: string): FormDoc => ({ kind: "form", title: "T", about: "robot", pages: [{ id: "p_1", title: "P", items: [
    { id: "q_1", type: scale.type, label: "Shooting", width: "full", column: "shooting", set: { middle, top: "Great" } },
  ] }] });
  const asked = askedIn([version(doc("OK"), 1)]);
  const [ask] = reworded(doc("So so"), asked), q: Question = { ...asked[0]!, form: "d", title: "T", about: "robot", ids: ["q_1"] };
  assert.deepEqual([ask!.was, ask!.now], ["Shooting (OK, 10 is Great)", "Shooting (So so, 10 is Great)"]);
  assert.equal(scaleOf(q), "10 is Great", "and beside a number stands what is right");
  all.delete(scale.type);
});

test("a tile has the words of its question, also when it knows a ranking by the id of the other alliance", () => {
  const tile = (label: string, question: string): Item => ({ id: "t_1", type: "stat", label, width: "full", set: { question } });
  const asked = [{ id: "q_1", label: "Cycles" }, { id: "red", ids: ["red", "blue"], label: "Ranking" }];
  const names = [tile("", "q_1"), tile("", "blue"), tile("My words", "q_1"), tile("", "gone")].map(item => nameOf(item, asked));
  assert.deepEqual(names, ["Cycles", "Ranking", "My words", "Big number"]);
});

test("an option that is no longer offered stays where it was in the list, because tables sort by it", () => {
  const options = (...names: string[]) => names.map(name => ({ id: "o_" + name, label: name }));
  const climb = (...names: string[]): FormDoc => ({ kind: "form", title: "T", about: "robot", pages: [{ id: "p_1", title: "P", items: [
    { id: "q_1", type: "choice", label: "Climb", width: "full", set: {}, options: options(...names) },
  ] }] });
  const order = (...versions: string[][]) =>
    askedIn(versions.map((names, n) => version(climb(...names), n + 1)))[0]!.options.map(({ label }) => label).join();
  const first = ["none", "low", "mid", "high"];
  assert.equal(order(first, ["low", "mid", "high"]), "none,low,mid,high");
  assert.equal(order(first, ["none", "low", "bar", "high"]), "none,low,mid,bar,high", "what took its place comes right behind it");
  assert.equal(order(first, ["none", "high"], ["none", "high", "deep"]), "none,low,mid,high,deep");
  assert.equal(order(["a", "b", "c"], ["c", "a"], ["a", "c"]), "a,b,c", "and it follows when the others are sorted");
});

test("what is locked stays locked: type, one or many, side of the alliance, and what a report is about", () => {
  const v1 = start("ranking"), asked = askedIn([version(v1, 1)]), v2 = structuredClone(v1);
  find(v2, "red").set.side = "blue";
  assert.match(says(checkDoc(v2, asked)), /cannot change any more/);
  const p1 = start("pit"), p2 = structuredClone(p1);
  find(p2, "prog_lang").set.many = true;
  assert.match(says(checkDoc(p2, askedIn([version(p1, 1)]))), /cannot change any more/);
  const m1 = start("match"), m2 = structuredClone(m1);
  find(m2, "driver_rank").type = "counter"; find(m2, "driver_rank").set = {};
  assert.match(says(checkDoc(m2, askedIn([version(m1, 1)]))), /cannot turn from rating into counter/);
  assert.match(says(checkDoc({ ...m1, about: "team" }, [], m1)), /cannot change after the first publish/);
});

test("a setting that counts something takes only whole numbers, and one that measures takes 2.5 as well", () => {
  const withSet = (type: string, set: Item["set"]): FormDoc => ({
    kind: "form", title: "T", about: "robot", pages: [{ id: "p_1", title: "P", items: [{ id: "q_1", type, label: "It", width: "full", set }] }],
  });
  assert.equal(says(checkDoc(withSet("photo", { most: 2.5 }), [])), "It: Most photos must be a whole number");
  assert.equal(says(checkDoc(withSet("photo", { most: 11 }), [])), "It: Most photos must be 1 to 10");
  assert.equal(says(checkDoc(withSet("number", { min: 2.5 }), [])), "");
});

test("reserved, equal, very long and strange labels all get their own column", () => {
  const items = ["Team", "Team", "Scout", "Climb", "Climb extra", "Climb", "constructor", "1st place", "Did the robot drop any game pieces while crossing the middle zone auto", "Did the robot drop any game pieces while crossing the middle zone teleop", "???"]
    .map((label, n): Item => ({ id: "q_" + n + "abc", type: "counter", label, width: "full", set: {} }));
  const doc: FormDoc = { kind: "form", title: "T", about: "robot", pages: [{ id: "p_1", title: "P", items }] };
  assert.deepEqual(checkDoc(doc, []), []);
  const names = questionsOf(nameColumns(doc, [])).map(i => i.column!);
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every(n => /^[a-z][a-z0-9_]{0,50}$/.test(n) && n !== "team" && n !== "scout"), names.join());
});

test("a question that was copied in the file is told what it needs, and gets a column named after its own words", () => {
  const doc = start("match"), copy = { ...structuredClone(find(doc, "breakdown")), label: "Climbed?" };
  doc.pages[0]!.items.push(copy);
  assert.deepEqual(checkDoc(doc, []), [{
    part: copy.id, says: "Climbed? uses the same id as something else on this form. What is copied needs an id of its own, for example q_climbed",
  }]);
  copy.id = "q_climbed";
  assert.deepEqual(checkDoc(doc, []), []);
  const asked = askedIn([version(start("match"), 1)]);
  for (const known of [[], asked]) assert.equal(find(nameColumns(doc, known), "climbed").id, "q_climbed", "and not breakdown_2 for good");
  assert.deepEqual(changesOf(start("match"), nameColumns(doc, asked), asked, {}).map(change => [change.about, change.data]), [
    ["Climbed?", "A new column, climbed. Reports saved before this show it as not asked."],
  ]);
});

test("a widget checks an answer with the same settings that its drawing gets, also those nobody has changed", () => {
  const photo: Item = { id: "q_1", type: "photo", label: "Front", width: "full", set: {} }, shots = (n: number) =>
    Array.from({ length: n }, (_, i) => "00000000-0000-4000-8000-00000000000" + i);
  assert.equal(checkAnswer(photo, shots(3)), null);
  assert.equal(checkAnswer(photo, shots(4)), "Keep 3 or fewer", "the drawing stops at three as well");
  assert.equal(checkAnswer({ ...photo, set: { most: 5 } }, shots(4)), null);
});

test("answers that do not fit are named one by one, and the extra button only counts where it exists", () => {
  const doc = start("match"), id = (c: string) => find(doc, c).id;
  const bad = checkAnswers(doc, { [id("auto_cycles")]: 2.5, [id("teleop_cycles")]: 9, [id("driver_rank")]: 6, [id("defense_rank")]: "na", [id("comments")]: "na", q_old: 1 });
  assert.deepEqual(Object.keys(bad).sort(), [id("auto_cycles"), id("driver_rank"), "q_old"].sort());
  assert.ok(checkAnswers(doc, { [id("auto_cycles")]: "na" })[id("auto_cycles")]);
  const pit = start("pit");
  assert.deepEqual(missing(pit, startAnswers(pit)).map(i => i.column), ["pic_robot_full"]);
});

test("the fingerprint does not depend on the order of keys", async () => {
  assert.equal(await hashOf({ a: 1, b: { c: [1, 2], d: null } }), await hashOf({ b: { d: null, c: [1, 2] }, a: 1, e: undefined }));
  assert.notEqual(await hashOf({ a: 1 }), await hashOf({ a: "1" }));
});
