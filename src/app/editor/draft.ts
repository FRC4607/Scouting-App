// The draft of one form, one result screen or the look, as this editor shows it: what the server has, and on top of it what was changed here
// and is not saved yet. Every change is sent by itself a moment later, and what others change comes in every few seconds.
import { computed, onUnmounted, ref, shallowReactive, shallowRef } from "vue";
import { AT_ONCE } from "../../shared/api.ts";
import type { DesignFile, Draft, Made, SendEdits } from "../../shared/api.ts";
import { readDoc, titleOf } from "../../shared/doc.ts";
import { opposite, replay, type Edit, type Sent } from "../../shared/draft.ts";
import { canonical, isSame, newId } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { sentenceOf } from "../common/said.ts";
import { call, Failed } from "../phone/api.ts";
import { isGone, leftBehind, openDrawer, tellGone } from "./drawer.ts";

const PAUSE = 600; // ms after the last change until it is sent
const EVERY = 10_000; // ms between two looks at what others have changed, and between two tries without signal

/** One step for Undo or Redo: what was made last, and what takes it back. */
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

export type OpenDraft = ReturnType<typeof openDraft>;

/** Call it in the setup of a component. The draft is closed together with it. me is the name of the admin who works here. */
export function openDraft(slug: string, me: string) {
  const address = "/api/admin/designs/" + slug;
  const file = shallowRef<DesignFile | null>(null); // as the server gave it last
  const waiting = shallowRef<Sent[]>([]); // changes it has not confirmed yet, the oldest first
  const trouble = ref(""); // why there is nothing to show, or why the changes are not saved yet
  const refused = ref(false); // the last change could not be taken, or one of those that waited, so it is gone again

  const doc = computed(() => file.value && replay(file.value.doc, [...file.value.edits.map(({ edit }) => edit), ...waiting.value]));

  /* ---------- changing ---------- */

  const own = computed((): Steps => steps.get(me + " " + file.value?.id) ?? { done: [], undone: [] });
  const setSteps = (next: Steps) => steps.set(me + " " + file.value!.id, next);
  let isTyping = false; // the last step was typed, and nothing else has happened since

  /** Makes changes that belong together, as one step for Undo. Letters typed one after the other into the same box are one step as well. */
  function make(edits: Edit[], isTyped = false): void {
    if (!doc.value || !edits.length) return;
    // The server would say no as well, but without signal only much later.
    refused.value = isReadable(doc.value) && !isReadable(replay(doc.value, edits));
    if (refused.value) return;
    const { done } = own.value, last = done.at(-1), [edit] = edits as [Edit];
    const isNext = isTyped && isTyping && edits.length === 1 && last?.made.length === 1 && isSameBox(last.made[0]!, edit);
    const goesOn = isNext && isStill(edit, last.made); // somebody else can have changed the box between two letters
    const step = { made: edits, back: goesOn ? last.back : against(edits) };
    setSteps({ done: [...(goesOn ? done.slice(0, -1) : done), step], undone: [] });
    isTyping = isTyped;
    queue(edits, goesOn);
  }

  /**
   * Undo and Redo do the same, each with its own list. What leads forward again is worked out at this moment and not when the step was made,
   * or it would leave out what somebody else has done to a new question since.
   */
  function turnBack(from: keyof Steps, to: keyof Steps): void {
    const step = own.value[from].at(-1);
    if (!step) return;
    // Nothing can be left of it. It moves to the other list all the same, or Redo would bring back something older.
    const made = step.back.filter(edit => isStill(edit, step.made)), back = against(made);
    setSteps({ ...own.value, [from]: own.value[from].slice(0, -1), [to]: [...own.value[to], { made, back }] });
    isTyping = false;
    if (made.length) queue(made);
  }
  /** What takes these changes back when they are made now. */
  function against(edits: Edit[]): Edit[] {
    const back: Edit[] = [];
    let now = doc.value!;
    for (const edit of edits) {
      back.unshift(...opposite(now, edit));
      now = replay(now, [edit]);
    }
    return back;
  }
  /** False when somebody else has set the same thing since this step was made, or has moved the same part to another place. Their word stays. */
  function isStill(next: Edit, made: Edit[]): boolean {
    const mine = made.findLast(edit => isSameBox(edit, next) || (edit.do === "move" && next.do === "move" && edit.part === next.part));
    if (mine?.do !== "move") return !mine || canonical(opposite(doc.value!, mine)) === canonical([mine]);
    // After a publish the draft does not know any more who has moved it, but the part still stands somewhere.
    const all = [...file.value!.edits.map(({ edit }) => edit), ...waiting.value];
    const last = all.findLast(edit => edit.do === "move" && edit.part === mine.part) ?? opposite(doc.value!, mine)[0];
    return last?.do === "move" && last.home === mine.home && last.after === mine.after;
  }

  /** goesOn: the last change was a letter in the same box, so this one takes its place if it is still here. */
  function queue(edits: Edit[], goesOn = false): void {
    const last = waiting.value.at(-1), before = goesOn && last && isSameBox(last, edits[0]!) && !flying.has(last.id) ? waiting.value.slice(0, -1) : waiting.value;
    waiting.value = [...before, ...edits.map((edit): Sent => ({ ...edit, id: newId("e") }))];
    void keep();
    plan(PAUSE);
  }

  /* ---------- what lies on this device ---------- */

  const isKept = ref(true); // this device has stored what waits
  let design = "", title = ""; // of the form that all of this is about. Another one can have its short name later
  const store = openDrawer(slug, new Promise<void>(done => { onUnmounted(done); }));
  /** emptied: names of the drawers of which all is in this one now. */
  const keep = async (emptied?: string[]) => { isKept.value = await store({ design, title, by: me, edits: waiting.value }, emptied); };
  /** What closed editors of this form have left behind is older than what was changed here, so it goes first. */
  async function takeOver(): Promise<void> {
    const all = (await leftBehind()).filter(one => one.slug === slug && isSame(one.by, me));
    if (!design && all[0]) ({ design, title } = all[0]);
    const left = all.filter(one => one.design === design), known = new Set(waiting.value.map(({ id }) => id));
    if (!left.length || isClosed) return;
    waiting.value = [...left.flatMap(({ edits }) => edits.filter(({ id }) => !known.has(id))), ...waiting.value];
    void keep(left.map(({ name }) => name));
    plan(PAUSE);
  }

  /* ---------- saving ---------- */

  let clock: ReturnType<typeof setTimeout> | undefined, work: Promise<void> | null = null;
  let isClosed = false; // what still waits then is sent from its drawer
  let isOld = true; // everything has to be had anew: at the start, and after somebody has published
  let flying = new Set<string>(); // ids of the changes that are on their way

  function plan(ms: number): void {
    clearTimeout(clock);
    if (!isClosed) clock = setTimeout(look, ms);
  }
  /** Nobody sees what others do in a window that is not in front. But what was changed there is sent, and at once when somebody leaves it. */
  function look(): void {
    if (isClosed || (document.hidden && !waiting.value.length)) return plan(EVERY);
    if (!isKept.value) void keep();
    takeOver().catch(() => {}); // nobody waits for it, so that saving works also when the storage does not
    save().catch(() => {});
  }
  document.addEventListener("visibilitychange", look);
  addEventListener("online", look);

  const save = (): Promise<void> => (work ??= send());
  /** Sends all that waits, and gets everything anew. Rejects with a sentence when that did not work. */
  function load(): Promise<void> {
    isOld = true;
    return save();
  }

  async function send(): Promise<void> {
    let most = AT_ONCE; // one by one after the server has refused something, to find out which one it is
    try {
      do {
        if (isOld) await getAll();
        else {
          const some = waiting.value.slice(0, most);
          flying = new Set(some.map(({ id }) => id));
          const reply = await post(some), now = file.value!;
          if (!reply && some.length > 1) most = 1;
          else if (reply && reply.base !== now.base) isOld = true;
          else take(reply?.edits && idsOf(reply.edits) !== idsOf(now.edits) ? { ...now, edits: reply.edits } : now, flying);
        }
      } while (isOld || waiting.value.length);
      trouble.value = "";
    } catch (e) {
      if (isGone(e)) leave();
      trouble.value = sentenceOf(e);
      throw e;
    } finally {
      work = null;
      flying = new Set();
      plan(EVERY);
    }
  }

  async function getAll(): Promise<void> {
    isOld = false; // before the call, because somebody may want all of it once more meanwhile
    try {
      const { reply } = await call<DesignFile>("GET", address);
      const isOther = design && design !== reply.id;
      if (isOther) throw new Failed("This form or screen is not there any more. Another one has its place now.", 404, true);
      take(reply, new Set(reply.edits.map(({ edit }) => edit.id)));
      ({ id: design } = reply);
      title = titleOf(doc.value!) || slug;
    } catch (e) {
      isOld = true;
      throw e;
    }
  }
  /** null when the server says no to the changes themselves. It would do so for ever, and everything behind them would wait. */
  async function post(edits: Sent[]): Promise<Draft | null> {
    const body: SendEdits = { edits, design, known: file.value!.edits.at(-1)?.edit.id };
    try {
      return (await call<Draft>("POST", address + "/edits", body)).reply;
    } catch (e) {
      if (!edits.length || !(e instanceof Failed) || !e.ours || ![400, 413].includes(e.status)) throw e;
      refused.value ||= edits.length === 1;
      return null;
    }
  }
  /**
   * In one go, or a change would be missing on the screen for a moment. What the server has had and has no more, although nobody has
   * published, is missing in a backup that was put back. So it waits again. The ids make sure that it counts once.
   */
  function take(next: DesignFile, confirmed: Set<string>): void {
    const has = new Set(next.edits.map(({ edit }) => edit.id)), { base = null, edits = [] } = file.value ?? {};
    const isPublished = base !== next.base && (base === null || next.versions.some(({ id }) => id === base)); // or that version is lost, too
    const lost = isPublished ? [] : edits.map(({ edit }) => edit).filter(({ id }) => !has.has(id));
    const rest = waiting.value.filter(({ id }) => !confirmed.has(id));
    file.value = next;
    if (!lost.length && rest.length === waiting.value.length) return;
    waiting.value = [...lost, ...rest];
    void keep();
  }
  /** Somebody has thrown it away. What was changed can never be saved any more, and the next one with this short name must not get it. */
  function leave(): void {
    if (waiting.value.length) tellGone(title, waiting.value);
    isClosed = true;
    file.value = null;
    waiting.value = [];
    void keep();
  }

  look();
  onUnmounted(() => {
    isClosed = true;
    clearTimeout(clock);
    document.removeEventListener("visibilitychange", look);
    removeEventListener("online", look);
  });

  return {
    slug, file, doc, waiting, trouble, refused, isKept,
    canUndo: computed(() => own.value.done.length > 0), canRedo: computed(() => own.value.undone.length > 0),
    make, undo: () => turnBack("done", "undone"), redo: () => turnBack("undone", "done"), load,
    /** After a publish from this editor, step by step would lead into the version before it. History leads there instead. */
    forgetSteps: () => setSteps({ done: [], undone: [] }),
  };
}

const idsOf = (edits: Made[]) => edits.map(({ edit }) => edit.id).join();
/** One change that nobody can read would break every editor. */
const isReadable = (doc: Doc) => typeof readDoc(doc) !== "string";
const isSameBox = (a: Edit, b: Edit) => a.do === "set" && b.do === "set" && a.part === b.part && a.key === b.key;
