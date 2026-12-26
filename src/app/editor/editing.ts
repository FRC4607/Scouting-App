// What is open in the editor: the page of the form, the picked item and the panel. None of it is stored.
import { computed, nextTick, ref, watch, type InjectionKey } from "vue";
import type { Preview } from "../../shared/preview.ts";
import { partIn, type Spot } from "../../shared/draft.ts";
import { titleOf } from "../../shared/doc.ts";
import { nameOf, questionsOf } from "../../shared/form.ts";
import type { Question } from "../../shared/results.ts";
import type { Doc, FormPage, Item } from "../../shared/types.ts";
import type { OpenDraft } from "./draft.ts";
import { pageOf, placeFor, type Action } from "./parts.ts";

/**
 * What the panel shows. whole: the form or the screen itself. add: the widgets that can be added at this place.
 * type: those that can take the place of the picked item. On a narrow screen the panel is closed while it is null.
 */
type Panel = { shows: "whole" } | { shows: "item" } | { shows: "add"; place: Spot } | { shows: "type" };

export type Editing = ReturnType<typeof useEditing>;
/** Editor.vue provides it, and all parts of the editor read it. */
export const EDITING: InjectionKey<Editing> = Symbol("editing");

/** How wide the canvas draws where there is room for both. It stays when somebody goes to another form. */
export const size = ref<"phone" | "tablet">("phone");
/** The version to which somebody has gone back, by the id of the form, and the one that was live then. Publish says so to the scouts. */
export const broughtBack = new Map<string, { number: number; doc: Doc; live: string | null }>();

/* ---------- places for the keyboard ---------- */

/** The button that lies over an item on the canvas. */
export const buttonOf = (id: string | null): HTMLElement | null => document.getElementById("item-" + id);
const inPanel = (what: string) => document.querySelector<HTMLElement>(".panel " + what);
const firstBox = () => inPanel(":is(input, select, textarea)") ?? inPanel("button");
const MENUS: Partial<Record<Panel["shows"], string>> = { add: "Pick what to add", type: "Pick another type" };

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

  // Somebody else can put the picked item on another page, or take its page away. The canvas goes along, because the panel is about it.
  const home = computed(() => item.value && partIn(doc.value!, item.value.id)?.home);
  watch(home, now => { openPage.value = now || openPage.value; }, { flush: "sync" });

  /* ---------- opening ---------- */

  let opener: HTMLElement | null = null; // where the keyboard was before the panel was opened

  /** Opens the page an item stands on, and picks it. With the keyboard the focus goes into the first box of the panel. */
  function pick(id: string, withKeyboard = false): void {
    if (!doc.value || !partIn(doc.value, id)) return;
    picked.value = turnTo(id, doc.value);
    open({ shows: picked.value ? "item" : "whole" }, withKeyboard);
    void nextTick(() => reveal());
  }
  function open(next: Panel | null, withKeyboard = false): void {
    if (!wanted.value) opener = document.activeElement as HTMLElement | null;
    wanted.value = next;
    if (next?.shows === "whole" || !next) picked.value = null;
    if (next && withKeyboard) void nextTick(() => firstBox()?.focus());
    // The press of a screen reader looks like that of a mouse, and leaves the keyboard where it is. These words are all there is to hear.
    else if (next) said.value = MENUS[next.shows] ?? "Settings of " + name() + " are open";
  }
  const name = () => (item.value ? nameOf(item.value, known.questions()) : titleOf(doc.value!));
  /** One step back: from a menu to the picked item, and from the item to the whole. The keyboard goes back to the canvas. */
  function close(): void {
    const id = picked.value;
    open(isMenu.value && item.value ? { shows: "item" } : null);
    // Nothing had the keyboard before a panel that has opened by itself, and then it goes to the title.
    void nextTick(() => (buttonOf(id) ?? (opener === document.body ? document.querySelector<HTMLElement>("h1") : opener))?.focus());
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
  /**
   * Brings an item into sight, on a narrow screen above the panel: with the room for its tools, and when that is too much, at least all of
   * it. The tools have the last word, because some items are higher than the screen.
   */
  function reveal(id = picked.value): void {
    const button = buttonOf(id), tools = id === picked.value ? document.querySelector(".tools") : null;
    for (const place of [button, button?.closest("[data-question]"), tools]) place?.scrollIntoView({ block: "nearest" });
  }

  /* ---------- changing ---------- */

  /** Makes the changes, picks what is new, and says what has happened. A new question waits for its words. */
  function make({ edits, id }: Action, words: string): void {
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
