// After a change of screen or page nothing can be pressed for half a second, so a double tap never presses what comes next.
// Then the focus goes to the title: the button that was pressed may be gone, and a screen reader says where it is now.
import { nextTick, ref } from "vue";
import { waits } from "../phone/waits.ts";

/**
 * For a moment no finger and no mouse can click. For a place where something else comes up under the finger while the keyboard has to stay
 * where it is, and for the click that a browser still sends after a mouse was let go.
 */
export function ignoreClicks(ms = waits.rest): void {
  const over = new AbortController();
  addEventListener("click", event => {
    if (event.detail === 0) return; // it comes from a key, and those are pressed on purpose
    event.stopPropagation();
    event.preventDefault();
  }, { signal: over.signal, capture: true });
  setTimeout(() => over.abort(), ms);
}

/** Whatever can be pressed is inert while this is true. */
export const resting = ref(false);
let latest = 0;

const title = () => document.querySelector<HTMLElement>("dialog[open] h2") ?? document.querySelector<HTMLElement>("h1");

/** focusOn gives the place for the keyboard when it is not the title. */
export async function rest(focusOn: () => HTMLElement | null = title): Promise<void> {
  const mine = ++latest;
  resting.value = true;
  await new Promise(done => setTimeout(done, waits.rest));
  if (mine !== latest) return; // it has changed once more meanwhile
  resting.value = false;
  await nextTick();
  const place = focusOn();
  if (place && place.tabIndex < 0) place.tabIndex = -1; // a title takes the focus only when it has this
  place?.focus();
}

/** For words about something that has closed a sheet. What is said while the sheet still lies over the screen, no screen reader hears. */
export const afterRest = (work: () => void): void => void setTimeout(work, waits.rest + 100);
