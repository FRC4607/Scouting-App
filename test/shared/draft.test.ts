// A draft is a list of small changes. These tests try to lose something with it: two admins at once, undo, pages that disappear.
import assert from "node:assert/strict";
import { test } from "node:test";
import { anew, anewDoc, editsTo, isVoid, opposite, partIn, replay, type Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { canonical } from "../../src/shared/text.ts";
import type { Asked, Doc, FormDoc, Item } from "../../src/shared/types.ts";
import { dice, type Dice } from "../help/dice.ts";

const question = (id: string, more: Partial<Item> = {}): Item => ({ id, type: "counter", label: id, width: "full", set: {}, ...more });
const start = (): FormDoc => ({
  kind: "form", title: "Match", about: "robot",
  pages: [
    { id: "p_one", title: "One", big: true, items: [question("auto"), question("teleop")] },
    { id: "p_two", title: "Two", items: [question("driver"), question("climb", { type: "choice", options: [{ id: "low", label: "Low" }, { id: "high", label: "High" }] })] },
  ],
});
const shape = (doc: Doc) => (doc as FormDoc).pages.map(page => page.title + ": " + page.items.map(item => item.label).join(", "));
const after = (...edits: Edit[]) => replay(start(), edits);

test("changes name parts by their ids and make a new document", () => {
  const before = start(), text = canonical(before);
  const doc = replay(before, [
    { do: "set", part: "auto", key: "label", to: "Auto fuel" },
    { do: "set", part: "auto", key: "set.max", to: 9 },
    { do: "set", part: "p_two", key: "title", to: "Finish" },
    { do: "set", part: "high", key: "label", to: "Top" },
    { do: "set", part: "", key: "title", to: "Match 2027" },
    { do: "add", value: question("tower"), home: "p_one", after: "auto" },
    { do: "add", value: { id: "mid", label: "Middle" }, home: "climb", after: "low" },
    { do: "move", part: "driver", home: "p_one", after: null },
    { do: "remove", part: "teleop" },
  ]);
  assert.deepEqual(shape(doc), ["One: driver, Auto fuel, tower", "Finish: climb"]);
  assert.equal((doc as FormDoc).title, "Match 2027");
  assert.deepEqual((partIn(doc, "climb")!.part as Item).options, [{ id: "low", label: "Low" }, { id: "mid", label: "Middle" }, { id: "high", label: "Top" }]);
  assert.deepEqual((partIn(doc, "auto")!.part as Item).set, { max: 9 });
  assert.equal(canonical(before), text, "the version itself never changes");
});

test("null takes a value away, and an id, a type or a list can never be set", () => {
  const doc = after(
    { do: "set", part: "p_one", key: "big", to: null }, { do: "set", part: "auto", key: "id", to: "other" },
    { do: "set", part: "auto", key: "type", to: "rating" }, { do: "set", part: "p_one", key: "items", to: [] }, { do: "set", part: "", key: "pages", to: [] },
  );
  assert.equal("big" in (doc as FormDoc).pages[0]!, false);
  assert.deepEqual(shape(doc), shape(start()));
  assert.equal((partIn(doc, "auto")!.part as Item).type, "counter");
});

test("a change to something that is gone does nothing, and one that comes twice counts once", () => {
  const add: Edit = { do: "add", value: question("tower"), home: "p_one", after: "auto" };
  const doc = after(
    add, add, { do: "remove", part: "driver" }, { do: "set", part: "driver", key: "label", to: "Driving" }, { do: "move", part: "driver", home: "p_one", after: null },
    { do: "remove", part: "driver" }, { do: "add", value: { id: "mid", label: "Middle" }, home: "driver", after: null },
  );
  assert.deepEqual(shape(doc), ["One: auto, tower, teleop", "Two: climb"]);
});

test("a question whose page is gone goes to the last page", () => {
  const added = after({ do: "remove", part: "p_two" }, { do: "add", value: question("tower"), home: "p_two", after: "driver" });
  assert.deepEqual(shape(added), ["One: auto, teleop, driver, climb, tower"]);
  const only = replay({ ...start(), pages: [start().pages[0]!] }, [{ do: "remove", part: "p_one" }]);
  assert.deepEqual(shape(only), ["One: auto, teleop"], "a form always has a page");
});

test("an option stays with its question", () => {
  const pick = question("pick", { type: "choice", options: [{ id: "left", label: "Left" }] }), add: Edit = { do: "add", value: pick, home: "p_two", after: null };
  const doc = after(add, { do: "move", part: "low", home: "pick", after: "left" }, { do: "move", part: "high", home: "climb", after: null });
  assert.deepEqual(["pick", "climb"].map(id => (partIn(doc, id)!.part as Item).options!.map(option => option.id)), [["left"], ["high", "low"]]);
});

test("a change does not count when a publish has locked what it is about, or when it brings what no setting can hold", () => {
  const asked = [{ id: "climb", fixed: { many: false } }] as unknown as Asked[], set = (part: string, key: string, to: unknown): Edit => ({ do: "set", part, key, to });
  const isIt = (edit: Edit, isPublished = true) => isVoid(edit, isPublished ? asked : [], isPublished);
  for (const edit of [set("", "about", "team"), set("climb", "set.many", true), set("climb", "set.many", null)]) assert.deepEqual([isIt(edit), isIt(edit, false)], [true, false], JSON.stringify(edit));
  for (const edit of [set("", "title", "Hang"), set("climb", "set.extra", "Not sure"), set("climb", "label", "Hang"), set("other", "set.many", true), set("p_one", "about", "x"), { do: "remove", part: "climb" } as const]) assert.equal(isIt(edit), false, JSON.stringify(edit));
  for (const odd of [{ a: 1 }, [1], [["a"]], [null]]) assert.deepEqual([isIt(set("auto", "set.low", odd)), isIt({ do: "add", value: question("new", { set: { low: odd } }), home: "p_one", after: null })], [true, true], JSON.stringify(odd));
  for (const fine of [null, "", "Weak", 2.5, false, [], ["q_1"]]) assert.equal(isIt(set("auto", "set.low", fine)), false);
});

test("result screens and the look are changed in the same way", () => {
  const page: Doc = { kind: "page", title: "Team", about: "team", items: [question("a"), question("b")] };
  const doc = replay(page, [{ do: "move", part: "b", home: "", after: null }, { do: "add", value: question("c"), home: "", after: "b" }]);
  assert.deepEqual((doc as typeof page).items.map(item => item.id), ["b", "c", "a"]);
  const look = replay({ kind: "look", accent: "#000000" } as Doc, [{ do: "set", part: "", key: "accent", to: "#f2b45f" }]);
  assert.deepEqual(look, { kind: "look", accent: "#f2b45f" });
});

/* ---------- whatever people do ---------- */

/** What the editor would make of a tap somewhere. */
function someEdit(doc: FormDoc, { below, chance, pick }: Dice, id: string): Edit[] {
  const pages = doc.pages, items = itemsOf(doc), kind = below(10);
  const home = pick(pages), place = { home: home.id, after: home.items.length && chance(70) ? pick(home.items).id : null };
  if (kind === 0) return [{ do: "add", value: { id, title: id, items: [] }, home: "", after: pick(pages).id }];
  if (kind === 1 && pages.length > 1) return [{ do: "remove", part: pick(pages).id }];
  if (kind === 2) return [{ do: "move", part: pick(pages).id, home: "", after: null }];
  if (kind < 5) return [{ do: "add", value: question(id, chance(50) ? { options: [{ id: "o" + id, label: "x" }] } : {}), ...place }];
  if (!items.length) return [];
  const item = pick(items);
  if (kind === 5) return [{ do: "remove", part: item.id }];
  if (kind === 6) return [{ do: "move", part: item.id, ...place }];
  if (kind === 7 && item.options) return [{ do: "add", value: { id, label: id }, home: item.id, after: null }];
  return [{ do: "set", part: item.id, key: pick(["label", "help", "set.max"]), to: chance(75) ? "to " + id : null }];
}
function someEdits(from: FormDoc, luck: Dice, name: string): Edit[] {
  const edits: Edit[] = [];
  for (let n = luck.below(6) + 1; n > 0; n--) edits.push(...someEdit(replay(from, edits) as FormDoc, luck, name + n));
  return edits;
}
const ids = (doc: Doc) => itemsOf(doc as FormDoc).map(item => item.id);

test("two admins at once: nothing gets lost that nobody took away, whoever comes first", () => {
  for (let run = 1; run <= 3000; run++) {
    const luck = dice(run), base = replay(start(), someEdits(start(), luck, "s")) as FormDoc;
    const mine = someEdits(base, luck, "m"), theirs = someEdits(base, luck, "t"), doc = replay(base, [...theirs, ...mine]);
    const gone = new Set([...mine, ...theirs].flatMap(edit => (edit.do === "remove" ? [edit.part] : [])));
    const made = [...mine, ...theirs].flatMap(edit => (edit.do === "add" && "type" in edit.value ? [edit.value.id] : []));
    const now = ids(doc), missing = [...ids(base), ...made].filter(id => !gone.has(id) && !now.includes(id));
    assert.deepEqual(missing, [], "run " + run);
    assert.equal(new Set(now).size, now.length, "nothing stands there twice, run " + run);
    const last = new Map(mine.flatMap(edit => (edit.do === "set" ? [[edit.part + " " + edit.key, edit] as const] : [])));
    for (const { part, key, to } of last.values()) {
      const found = partIn(doc, part)?.part as Record<string, any> | undefined;
      if (found) assert.equal((key.startsWith("set.") ? found.set[key.slice(4)] : found[key]) ?? null, to, "the last word counts, run " + run);
    }
  }
});

test("undo leads back to exactly what was there, one step after the other", () => {
  for (let run = 1; run <= 3000; run++) {
    const luck = dice(run), done: Edit[] = [], back: Edit[][] = [], states: string[] = [];
    for (let n = 0; n < 6; n++) {
      const doc = replay(start(), done) as FormDoc;
      states.push(canonical(doc));
      const [edit] = someEdit(doc, luck, "n" + n);
      if (!edit) continue;
      back.push(opposite(doc, edit));
      done.push(edit);
      const undone = replay(start(), [...done, ...back.at(-1)!]);
      assert.equal(canonical(undone), states.at(-1), "run " + run + ", " + JSON.stringify(edit));
    }
    const all = replay(start(), [...done, ...back.toReversed().flat()]);
    assert.equal(canonical(all), canonical(start()), "run " + run);
  }
});

test("any document can be reached from any other with small changes, also from nothing", () => {
  const nothing: FormDoc = { kind: "form", title: "", about: "robot", pages: [] };
  for (let run = 1; run <= 1500; run++) {
    const luck = dice(run), one = replay(start(), someEdits(start(), luck, "a")), other = replay(luck.chance(50) ? one : start(), someEdits(start(), luck, "b"));
    for (const [from, to] of [[one, other], [other, one], [nothing, other]] as const)
      assert.equal(canonical(replay(from, editsTo(from, to))), canonical(to), "run " + run);
    assert.deepEqual(editsTo(one, one), []);
  }
  const look = { kind: "look", accent: "#000000", radius: 2 } as Doc, next = { kind: "look", accent: "#ffffff", radius: 2 } as Doc;
  assert.deepEqual(editsTo(look, next), [{ do: "set", part: "", key: "accent", to: "#ffffff" }]);
});

test("going back to an earlier version keeps what somebody else adds at the same time", () => {
  const live = after({ do: "remove", part: "climb" }, { do: "set", part: "auto", key: "label", to: "Auto fuel" }), hers: Edit = { do: "add", value: question("fouls"), home: "p_two", after: "driver" };
  const back = editsTo(live, start());
  for (const edits of [[...back, hers], [hers, ...back]]) assert.deepEqual(shape(replay(live, edits)), ["One: auto, teleop", "Two: driver, " + (edits[0] === hers ? "climb, fouls" : "fouls, climb")]);
});

test("a question that is of another type now is a new part, although it has the same id", () => {
  const next = start();
  next.pages[1]!.items[1] = question("climb", { type: "counter" });
  assert.equal(canonical(replay(start(), editsTo(start(), next))), canonical(next));
});

test("a copy has new ids for everything in it, and only a whole form keeps the names of its columns", () => {
  const form = start(), known = new Set(["p_one", "p_two", ...ids(form), "low", "high"]);
  form.pages[0]!.items[0]!.column = "auto";
  const copy = anewDoc(form), made = [...copy.pages.map(page => page.id), ...ids(copy), ...itemsOf(copy).flatMap(item => item.options ?? []).map(option => option.id)];
  assert.deepEqual([made.length, new Set(made).size, made.filter(id => known.has(id))], [8, 8, []]);
  assert.deepEqual(shape(copy), shape(form));
  assert.equal(copy.pages[0]!.items[0]!.column, "auto");
  const [one, two] = [anew(form.pages[0]!.items[0]!), anew(form.pages[1]!.items[1]!)];
  assert.equal("column" in one, false);
  assert.deepEqual(two.options!.map(option => option.label), ["Low", "High"]);
});
