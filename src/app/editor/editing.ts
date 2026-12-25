// What is open in the editor: the page of the form, the picked item and the panel. None of it is stored.
import { computed, nextTick, ref, type InjectionKey } from "vue";
import type { Preview } from "../../shared/preview.ts";
import { partIn, type Place } from "../../shared/draft.ts";
import { questionsOf } from "../../shared/form.ts";
import type { Question } from "../../shared/results.ts";
import type { Doc, FormPage, Item } from "../../shared/types.ts";
import type { OpenDraft } from "./draft.ts";
import { pageOf, placeFor, type Made } from "./parts.ts";

/**
 * What the panel shows. whole: the form or the screen itself. add: the widgets that can be added at this place.
 * type: those that can take the place of the picked item. On a narrow screen the panel is closed while it is null.
 */
export type Panel = { shows: "whole" } | { shows: "item" } | { shows: "add"; place: Place } | { shows: "type" };

export type Editing = ReturnType<typeof useEditing>;
/** Editor.vue provides it, and all parts of the editor read it. */
export const EDITING: InjectionKey<Editing> = Symbol("editing");

/** How wide the canvas draws where there is room for both. It stays when somebody goes to another form. */
export const size = ref<"phone" | "tablet">("phone");

/* ---------- places for the keyboard ---------- */

/** The button that lies over an item on the canvas. */
export const buttonOf = (id: string | null): HTMLElement | null => document.getElementById("item-" + id);
const inPanel = (what: string) => document.querySelector<HTMLElement>(".panel " + what);
const firstBox = () => inPanel(":is(input, select, textarea)") ?? inPanel("button");

export function useEditing(draft: OpenDraft, known: { questions: () => Question[]; preview: () => Preview }) {
  const { doc } = draft;
  const picked = ref<string | null>(null), openPage = ref<string | null>(null), wanted = ref<Panel | null>(null);
  const said = ref(""); // for screen readers: what has just happened

  /** Of a form. Null on result screens and for the look. */
  const page = computed((): FormPage | null => (doc.value?.kind === "form" ? pageOf(doc.value, openPage.value) ?? null : null));
  /** Null also when somebody else has taken it off meanwhile. */
  const item = computed((): Item | null =>
    (picked.value && doc.value ? (partIn(doc.value, picked.value)?.part as Item | undefined) ?? null : null));
  /** An item that is gone has no panel, for example after Undo. */
  const panel = computed((): Panel | null =>
    (["item", "type"].includes(wanted.value?.shows ?? "") && !item.value ? null : wanted.value));
  const isMenu = computed(() => ["add", "type"].includes(panel.value?.shows ?? ""));

  /* ---------- opening ---------- */

  let opener: HTMLElement | null = null; // where the keyboard was before the panel was opened

  /** Opens the page an item stands on, and picks it. With the keyboard the focus goes into the first box of the panel. */
  function pick(id: string, withKeyboard = false): void {
    if (!doc.value || !partIn(doc.value, id)) return;
    const next = turnTo(id, doc.value);
    open({ shows: next ? "item" : "whole" }, withKeyboard);
    picked.value = next;
    void nextTick(() => reveal());
  }
  function open(next: Panel | null, withKeyboard = false): void {
    if (!wanted.value) opener = document.activeElement as HTMLElement | null;
    wanted.value = next;
    if (next?.shows === "whole" || !next) picked.value = null;
    if (next && withKeyboard) void nextTick(() => firstBox()?.focus());
  }
  /** One step back: from a menu to the picked item, and from the item to the whole. The keyboard goes back to the canvas. */
  function close(): void {
    const id = picked.value;
    open(isMenu.value && item.value ? { shows: "item" } : null);
    void nextTick(() => (buttonOf(id) ?? opener)?.focus());
  }
  /** For the Escape key. From its panel it leads back to an item that stays picked, or the keyboard would never get to its tools. */
  function escape(): void {
    const id = picked.value, isInPanel = !isMenu.value && document.activeElement?.closest(".panel");
    if (id || wanted.value) close();
    if (isInPanel) picked.value = id;
  }

  /** Opens the page where a part stands. Gives the question or tile it belongs to, null for a page. */
  function turnTo(id: string, where: Doc): string | null {
    const found = partIn(where, id);
    if (found?.level === "option") return turnTo(found.home, where);
    openPage.value = (found?.level === "page" ? id : found?.home) || openPage.value;
    return found?.level === "item" ? id : null;
  }
  /**
   * Opens what keeps it from going live, and gives the way to the box where it is put right, which is marked as wrong.
   * Without one that is the panel, because it opens no keyboard.
   */
  function lead(part: string): () => HTMLElement | null {
    const now = doc.value!, isPage = now.kind === "form" && now.pages.some(({ id }) => id === part);
    const asksNothing = now.kind === "form" && !!now.title.trim() && !questionsOf(now).length;
    if (part) pick(part);
    else open(asksNothing ? { shows: "add", place: placeFor(now, null, page.value!.id) } : { shows: "whole" });
    return () => inPanel((isPage ? "[data-part=" + JSON.stringify(part) + "]" : "") + "[aria-invalid=true]") ?? document.querySelector(".panel");
  }
  /** Brings an item into sight, on a narrow screen above the panel: with the room for its tools, and when that is too much, at least all of it. */
  function reveal(id = picked.value): void {
    const button = buttonOf(id);
    for (const place of [button, button?.closest("[data-question]")]) place?.scrollIntoView({ block: "nearest" });
  }

  /* ---------- changing ---------- */

  /** Makes the changes, picks what is new, and says what has happened. A new question waits for its words. */
  function make({ edits, id }: Made, words: string): void {
    const isNameless = doc.value?.kind === "form" && edits.some(edit => edit.do === "add" && "type" in edit.value && !edit.value.label);
    draft.make(edits);
    pick(id);
    said.value = words;
    void nextTick(() => {
      if (isNameless) firstBox()?.focus();
      else if (document.activeElement === document.body) document.querySelector<HTMLElement>(".panel")?.focus(); // what was pressed is gone
    });
  }
  /** For undo and redo. They lead to what has changed, or nobody would see it. */
  function step(work: () => void, words: string): void {
    const before = doc.value!;
    work();
    if (doc.value === before) return; // there was nothing to undo any more
    const edit = draft.waiting.value.at(-1), id = edit?.do === "add" ? edit.value.id : edit?.part ?? "";
    const changed = turnTo(id, partIn(doc.value!, id) ? doc.value! : before);
    said.value = said.value === words ? words + "." : words; // what stays the same is not read out a second time
    void nextTick(() => reveal(changed));
  }

  return {
    draft, picked, page, item, panel, said, openPage, pick, open, close, escape, lead, reveal, make,
    undo: () => step(draft.undo, "Undone"), redo: () => step(draft.redo, "Done again"),
    questions: computed(known.questions), preview: computed(known.preview), isMenu,
  };
}
