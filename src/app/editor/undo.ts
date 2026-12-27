// Undo and Redo in the editor. Both only make ordinary changes of the draft, so they never take away what somebody else has done since.
import { computed, shallowReactive } from "vue";
import { opposite, replay, type Edit } from "../../shared/draft.ts";
import { canonical } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";

/** What was made last, and what takes it back. */
interface Step {
  made: Edit[];
  back: Edit[];
}
type Steps = Record<"done" | "undone", Step[]>;
/**
 * Of every admin and every form, for as long as the app is open. A look at another form takes nothing away, and neither does a publish by
 * somebody else, because a step names its parts by their ids and still fits.
 */
const steps = shallowReactive(new Map<string, Steps>());

/** The draft that the steps are about. */
interface Changing {
  name(): string; // of the admin and of the form
  doc(): Doc; // as it is shown now
  edits(): Edit[]; // everything in it, also what the server has not confirmed yet
  /** Puts changes into it. goesOn: the last one was a letter in the same box, so this one takes its place. */
  put(edits: Edit[], goesOn?: boolean): void;
}

export function useUndo({ name, doc, edits: all, put }: Changing) {
  const own = computed((): Steps => steps.get(name()) ?? { done: [], undone: [] });
  const setSteps = (next: Steps) => steps.set(name(), next);
  let isTyping = false; // the last step was typed, and nothing else has happened since

  /** Puts changes into the draft, as one step. Letters typed one after the other into the same box are one step as well. */
  function add(edits: Edit[], isTyped: boolean): void {
    const { done } = own.value, last = done.at(-1), [edit] = edits as [Edit];
    const isNext = isTyped && isTyping && edits.length === 1 && last?.made.length === 1 && isSameBox(last.made[0]!, edit);
    const goesOn = isNext && isStill(edit, last.made); // somebody else can have changed the box between two letters
    const step = { made: edits, back: goesOn ? last.back : against(edits) };
    setSteps({ done: [...(goesOn ? done.slice(0, -1) : done), step], undone: [] });
    isTyping = isTyped;
    put(edits, goesOn);
  }

  /**
   * Undo and Redo do the same, each with its own list. What leads forward again is worked out at this moment and not when the step was
   * made, or it would leave out what somebody else has done to a new question since.
   */
  function turnBack(from: keyof Steps, to: keyof Steps): void {
    const step = own.value[from].at(-1);
    if (!step) return;
    // Nothing can be left of it. It moves to the other list all the same, or Redo would bring back something older.
    const made = step.back.filter(edit => isStill(edit, step.made)), back = against(made);
    setSteps({ ...own.value, [from]: own.value[from].slice(0, -1), [to]: [...own.value[to], { made, back }] });
    isTyping = false;
    if (made.length) put(made);
  }
  /** What takes these changes back when they are made now. */
  function against(edits: Edit[]): Edit[] {
    const back: Edit[] = [];
    let now = doc();
    for (const edit of edits) {
      back.unshift(...opposite(now, edit));
      now = replay(now, [edit]);
    }
    return back;
  }
  /** False when somebody else has set the same thing since then, or has moved the same part to another place. Their word stays. */
  function isStill(next: Edit, made: Edit[]): boolean {
    const mine = made.findLast(edit => isSameBox(edit, next) || (edit.do === "move" && next.do === "move" && edit.part === next.part));
    if (mine?.do !== "move") return !mine || canonical(opposite(doc(), mine)) === canonical([mine]);
    // After a publish the draft does not know any more who has moved it, but the part still stands somewhere.
    const last = all().findLast(edit => edit.do === "move" && edit.part === mine.part) ?? opposite(doc(), mine)[0];
    return last?.do === "move" && last.home === mine.home && last.after === mine.after;
  }

  return {
    add,
    canUndo: computed(() => own.value.done.length > 0), canRedo: computed(() => own.value.undone.length > 0),
    undo: () => turnBack("done", "undone"), redo: () => turnBack("undone", "done"),
    /**
     * After a publish from this editor, step by step would lead into the version before it. History leads there instead. Call it when the publish
     * begins, and what it gives when that is done: what somebody has changed meanwhile can still be taken back.
     */
    forgetSteps() {
      const old = new Set([...own.value.done, ...own.value.undone]), since = (steps: Step[]) => steps.filter(step => !old.has(step));
      return () => setSteps({ done: since(own.value.done), undone: since(own.value.undone) });
    },
  };
}

export const isSameBox = (a: Edit, b: Edit) => a.do === "set" && b.do === "set" && a.part === b.part && a.key === b.key;
