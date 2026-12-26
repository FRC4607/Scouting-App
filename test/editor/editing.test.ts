// What is open in the editor after somebody has picked, added, undone or lost something, without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { computed, shallowRef } from "vue";
import type { OpenDraft } from "../../src/app/editor/draft.ts";
import { useEditing } from "../../src/app/editor/editing.ts";
import { replay, type Edit, type Sent } from "../../src/shared/draft.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import pit from "../../src/server/start/pit.json" with { type: "json" };

const nothing = () => null; // is drawn here
Object.assign(globalThis, { document: { getElementById: nothing, querySelector: nothing } });

const form = pit as FormDoc, [robot, scoring, third] = form.pages as [FormDoc["pages"][0], FormDoc["pages"][0], FormDoc["pages"][0]];
const choice = robot.items.find(({ options }) => options)!, later = scoring.items[0]!;

/** The pit form is open. undone: what Undo changes. */
function begin(undone: Edit[] = []) {
  const waiting = shallowRef<Sent[]>([]), doc = computed(() => replay(form, waiting.value));
  const make = (edits: Edit[]) => { waiting.value = [...waiting.value, ...edits.map((edit): Sent => ({ ...edit, id: "e" }))]; };
  const draft = { doc, waiting, make, undo: () => make(undone) } as unknown as OpenDraft;
  const editing = useEditing(draft, { questions: () => [], preview: () => ({ stops: [], asks: [], changes: [] }) });
  const now = () => [editing.page.value!.title, editing.item.value?.label ?? null, editing.panel.value?.shows ?? null];
  return { ...editing, make: editing.make, now };
}

test("a question opens its page and its panel, an option those of its question, and a page the panel of the whole form", () => {
  const { pick, now } = begin();
  assert.deepEqual(now(), ["Robot", null, null]);
  pick(later.id);
  assert.deepEqual(now(), ["Scoring", later.label, "item"]);
  pick(choice.options![1]!.id);
  assert.deepEqual(now(), ["Robot", choice.label, "item"]);
  pick(scoring.id);
  assert.deepEqual(now(), ["Scoring", null, "whole"]);
  pick("q_gone");
  assert.deepEqual(now(), ["Scoring", null, "whole"], "what is not there changes nothing");
});

test("a menu leads back to the item it was opened from, and the panel of an item that is gone is closed", () => {
  const { pick, open, close, draft, now } = begin();
  pick(later.id);
  open({ shows: "type" });
  close();
  assert.deepEqual(now(), ["Scoring", later.label, "item"]);
  open({ shows: "add", place: { home: scoring.id, after: later.id } });
  draft.make([{ do: "remove", part: later.id }]);
  assert.deepEqual(now(), ["Scoring", null, "add"], "there is still a place for something new");
  close();
  assert.deepEqual(now(), ["Scoring", null, null]);
});

test("when somebody else moves the open question or takes its page away, the canvas goes along with it", () => {
  const { pick, draft, now } = begin();
  pick(later.id);
  draft.make([{ do: "move", part: later.id, home: third.id, after: null }]);
  assert.deepEqual(now(), [third.title, later.label, "item"]);
  draft.make([{ do: "move", part: later.id, home: scoring.id, after: null }, { do: "remove", part: third.id }]);
  assert.deepEqual(now(), ["Scoring", later.label, "item"]);
});

test("what opens is said when the keyboard stays where it is, because the press of a screen reader looks like that of a mouse", () => {
  const { pick, open, said, make } = begin();
  pick(later.id);
  assert.equal(said.value, "Settings of " + later.label + " are open");
  open({ shows: "type" });
  assert.equal(said.value, "Pick another type");
  open({ shows: "add", place: { home: scoring.id, after: null } });
  assert.equal(said.value, "Pick what to add");
  pick(scoring.id);
  assert.equal(said.value, "Settings of Pit are open");
  make({ edits: [], id: later.id }, "It is copied");
  assert.equal(said.value, "It is copied", "what has happened is more than what is open");
  pick(later.id, true);
  assert.equal(said.value, "It is copied", "the keyboard goes there itself");
});

test("a second Undo is read out as well, although the words are the same", () => {
  const { undo, said } = begin([{ do: "set", part: later.id, key: "label", to: "Other words" }]), heard: string[] = [];
  for (let n = 0; n < 3; n++) {
    undo();
    heard.push(said.value);
  }
  assert.ok(heard.every((words, n) => /^Undone/.test(words) && words !== heard[n - 1]), heard.join(" | "));
});

test("Undo opens the page where something changes, also when it is an option or something that goes away", () => {
  for (const undone of [
    { do: "set", part: later.id, key: "label", to: "Other words" }, { do: "remove", part: later.id },
    { do: "set", part: scoring.items.find(({ options }) => options)!.options![0]!.id, key: "label", to: "Another word" },
  ] satisfies Edit[]) {
    const { undo, pick, now } = begin([undone]);
    pick(robot.items[0]!.id);
    undo();
    assert.deepEqual(now(), ["Scoring", robot.items[0]!.label, "item"], JSON.stringify(undone));
  }
});
