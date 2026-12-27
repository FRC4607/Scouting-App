// What many screens do in the same way: one thing a person asked for, a new place for the keyboard, a step back, a file to take along.
import { nextTick, onUnmounted, ref, watch, type Ref } from "vue";
import { sentenceOf } from "./said.ts";

/** What came of it, for the person. Outcome.vue shows it beside the button. */
export interface Feedback {
  good: boolean;
  text: string;
}

/**
 * One thing a person asked for: is it still going on, and what came of it?
 * title is a heading that stays there, for work that takes away the button that was pressed.
 */
export function useWork(title?: Readonly<Ref<HTMLElement | null>>) {
  const busy = ref(false), outcome = ref<Feedback | null>(null);

  /** Never does two things at once. work gives a sentence for the person, or nothing when the screen shows it anyway. Tells if it worked. */
  async function run(work: () => Promise<string | void>): Promise<boolean> {
    if (busy.value) return false;
    busy.value = true;
    outcome.value = null;
    try {
      const text = await work();
      if (text) outcome.value = { good: true, text };
      return true;
    } catch (e) {
      outcome.value = { good: false, text: sentenceOf(e) };
      return false;
    } finally {
      busy.value = false;
    }
  }

  /** Says what came of something that another part of the screen has done, and goes to the title. */
  function tell(text: string): void {
    outcome.value = text ? { good: true, text } : null;
    void focusIfLost(() => title?.value);
  }
  return { busy, outcome, run, tell };
}

/**
 * When the button that was pressed is gone, the keyboard and a screen reader need a new place to stand.
 * place is looked up after the screen has changed.
 */
export async function focusOn(place: () => HTMLElement | null | undefined, options?: FocusOptions): Promise<void> {
  await nextTick();
  place()?.focus(options);
}
/**
 * For the button Try again. It is gone when that has worked, so the focus goes to the title of the screen. The page does not scroll there:
 * the answer can come late, and somebody has read on meanwhile.
 */
export async function tryAgain(load: () => Promise<unknown>): Promise<void> {
  await load();
  await focusOn(() => (document.activeElement === document.body ? document.querySelector("h1") : null), { preventScroll: true });
}

/**
 * As focusOn, but after an answer of the server. That can take long. Whoever is at work somewhere else by then keeps the keyboard there, and the
 * page stays where somebody has scrolled to.
 */
export async function focusIfLost(place: () => HTMLElement | null | undefined): Promise<void> {
  await nextTick();
  if (document.activeElement === document.body) place()?.focus({ preventScroll: true });
}

/**
 * For what happens when somebody leaves a box. A press on something else has taken the focus away and is still going on. When the page
 * grows now, it moves the button away from under the finger, and the press does nothing. So this waits until the press is over.
 */
export function afterPress(work: () => void): void {
  let isDone = false;
  const once = () => {
    if (!isDone) work();
    isDone = true;
  };
  addEventListener("mouseup", once, { once: true, capture: true }); // it comes after a tap with a finger, too
  setTimeout(once, 300); // the Tab key has moved the focus
}

/**
 * People close what lies over a screen with the button of the phone that goes back. So while it is open it has a step of its own in the
 * history of the browser. Call it in the setup of a component.
 */
export function closeWithBack(isOpen: () => boolean, close: () => void): void {
  let hasStep = false, isLeaving = false; // isLeaving: it was closed in another way, and the browser is still on its way out of that step
  function adjust(): void {
    if (isLeaving || isOpen() === hasStep) return;
    isLeaving = hasStep;
    if (hasStep) history.back();
    else history.pushState(null, "");
    hasStep = true;
  }
  function wentBack(): void {
    if (!hasStep) return;
    hasStep = false;
    if (isLeaving) isLeaving = false;
    else close();
    adjust(); // it can be open again, or still
  }
  watch(isOpen, adjust);
  addEventListener("popstate", wentBack);
  onUnmounted(() => removeEventListener("popstate", wentBack));
}

/** Gives the person a file. */
export function saveFile(content: Blob, name: string): void {
  const link = document.createElement("a"), address = URL.createObjectURL(content);
  link.href = address;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(address), 60_000); // some browsers still read it for a while
}
