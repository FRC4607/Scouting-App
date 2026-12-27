// What the app tells the person: a sentence when something did not work, and one line above the bar at the bottom.
import { ref } from "vue";
import { Failed } from "../phone/api.ts";
import { ChangedElsewhere } from "../phone/entries.ts";
import { path } from "../route.ts";

/** Our own errors carry a sentence for the person in front of the screen. All others are mistakes in the code, and their words help nobody here. */
export function sentenceOf(problem: unknown): string {
  const isOurs = problem instanceof Error && (problem.constructor === Error || problem instanceof Failed || problem instanceof ChangedElsewhere);
  if (isOurs) return problem.message;
  console.error(problem);
  return "This did not work. Try again.";
}

/* ---------- the line above the bar ---------- */

interface Line {
  text: string;
  isProblem: boolean;
  isLate?: boolean; // it is about something that was left before
  screen: string; // its address
}
export const said = ref<Line | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Good news goes away by itself. On a form it stays until the scout goes on, because the buttons stand right above it: they would move, and
 * a finger that counts would hit the wrong one.
 */
export function say(text: string): void {
  clearTimeout(timer);
  said.value = { text, isProblem: false, screen: path.value };
  if (!path.value.startsWith("/fill/")) timer = setTimeout(hush, 6000);
}
/** A problem stays until the scout tries something else. */
export function complain(problem: unknown, isLate = false): void {
  clearTimeout(timer);
  said.value = { text: sentenceOf(problem), isProblem: true, isLate, screen: path.value };
}
export function hush(): void {
  said.value = null;
}
/** Nothing that was said on one screen follows the scout to the next. Only what comes late does so once: it can come right before that tap. */
export function hushOthers(): void {
  if (said.value?.screen === path.value) return;
  said.value = said.value?.isLate ? { ...said.value, isLate: false, screen: path.value } : null;
}

/** Runs what a button does and says so when it does not work. */
export async function attempt(work: () => Promise<unknown>): Promise<void> {
  hush();
  try {
    await work();
  } catch (problem) {
    complain(problem);
  }
}
