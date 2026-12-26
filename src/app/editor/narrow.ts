// What a narrow screen and the keyboard of a phone need. How the editor looks there stands in the styles of Editor.vue.
import { nextTick, onMounted, onUnmounted, ref, watch, type Ref } from "vue";
import { ignoreClicks } from "../common/rest.ts";
import { closeWithBack } from "../common/work.ts";
import type { Editing } from "./editing.ts";

/** isStuck: the line about saving stands above the canvas now, and takes some of its room. */
export function useNarrow({ draft, panel, isMenu, open, close, reveal }: Editing, isStuck: Ref<boolean>) {
  const narrow = matchMedia("(max-width: 899.98px)"); // as in Editor.vue
  closeWithBack(() => narrow.matches && panel.value !== null, close);
  watch(() => draft.doc.value?.kind, kind => { // nothing but the panel can be used on that tab
    if (kind === "look" && narrow.matches) open({ shows: "whole" });
  }, { immediate: true });
  // A menu comes up where somebody has just tapped, and so does what is made with it. The second half of a double tap must not press that.
  // Whoever knows the menu is as quick, but presses at another place.
  const listening = new AbortController();
  let last: MouseEvent | undefined;
  addEventListener("click", event => { last = event; }, { signal: listening.signal, capture: true });
  watch(isMenu, () => ignoreClicks(last));

  /** The keyboard lies over the page and does not make it smaller. Only this says what is left to see. */
  const view = window.visualViewport!, high = ref(view.height), from = ref(view.offsetTop);
  function measure(): void {
    if (view.scale > 1.01) return; // somebody has zoomed in to read, and it is about that now
    high.value = view.height;
    from.value = view.offsetTop;
  }
  onMounted(() => { for (const type of ["resize", "scroll"]) view.addEventListener(type, measure, { signal: listening.signal }); });
  onUnmounted(() => listening.abort());

  /** The title of the panel stays in sight. But when it would take a third of the panel or more, it scrolls away with all the rest. */
  const isTight = ref(false);
  /** What the panel is about stays in sight above it, and in the panel the box in which somebody types, together with its name. */
  watch([high, panel, isStuck], async () => {
    const title = document.querySelector<HTMLElement>(".panel h2")?.offsetHeight ?? 0;
    isTight.value = title * 6 > high.value; // the panel has half of the height
    await nextTick();
    reveal();
    const box = document.querySelector(".panel :focus");
    (box?.closest(".setting") ?? box)?.scrollIntoView({ block: "nearest" });
  }, { flush: "post" });

  return { high, from, isTight };
}
