// What the parts of the Setup screen do in the same way: one thing a person asked for, a new place for the keyboard, a file to take along.
import { nextTick, ref, type Ref } from "vue";
import { sentenceOf } from "../common/said.ts";

/** What stands beside the button afterwards. */
export interface Outcome {
  good: boolean;
  text: string;
}

/**
 * One thing a person asked for: is it still going on, and what came of it?
 * title is a heading that stays there, for work that takes away the button that was pressed.
 */
export function useWork(title?: Readonly<Ref<HTMLElement | null>>) {
  const busy = ref(false), outcome = ref<Outcome | null>(null);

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
    void focusOn(() => title?.value);
  }
  return { busy, outcome, run, tell };
}

/**
 * When the button that was pressed is gone, the keyboard and a screen reader need a new place to stand.
 * place is looked up after the screen has changed.
 */
export async function focusOn(place: () => HTMLElement | null | undefined): Promise<void> {
  await nextTick();
  place()?.focus();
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
