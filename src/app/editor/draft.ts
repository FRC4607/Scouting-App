// The draft of one form, one result screen or the look, as this editor shows it: what the server has, and on top of it what was changed here
// and is not saved yet. Every change is sent by itself a moment later, and what others change comes in every few seconds.
import { computed, onUnmounted, ref, shallowRef } from "vue";
import type { DesignFile, Draft, SendEdits } from "../../shared/api.ts";
import { readDoc } from "../../shared/doc.ts";
import { opposite, partIn, replay, type Edit, type Sent } from "../../shared/draft.ts";
import { canonical, newId } from "../../shared/text.ts";
import type { Doc } from "../../shared/types.ts";
import { sentenceOf } from "../common/said.ts";
import { call, Failed } from "../phone/api.ts";
import { leftBehind, openDrawer } from "./drawer.ts";

const PAUSE = 600; // ms after the last change until it is sent
const EVERY = 10_000; // ms between two looks at what others have changed, and between two tries without signal

/** One step of undo and redo: what it has made, and what takes it back. */
interface Step {
  edits: Edit[];
  back: Edit[];
}

export type OpenDraft = ReturnType<typeof openDraft>;

/** Call it in the setup of a component. The draft is closed together with it. */
export function openDraft(slug: string) {
  const address = "/api/admin/designs/" + slug;
  const file = shallowRef<DesignFile | null>(null); // as the server gave it last
  const waiting = shallowRef<Sent[]>([]); // changes it has not confirmed yet, the oldest first
  const trouble = ref(""); // why there is nothing to show, or why the changes are not saved yet
  const refused = ref(false); // the last change could not be taken, or one of those that waited, so it is gone again

  const doc = computed(() => file.value && replay(file.value.doc, [...file.value.edits.map(({ edit }) => edit), ...waiting.value]));

  /* ---------- changing ---------- */

  const done = shallowRef<Step[]>([]), undone = shallowRef<Step[]>([]);
  let isTyping = false; // the last step was typed, and nothing else has happened since

  /** Makes changes that belong together, as one step for Undo. Letters typed one after the other into the same box are one step as well. */
  function make(edits: Edit[], isTyped = false): void {
    if (!doc.value || !edits.length) return;
    const back: Edit[] = [], last = done.value.at(-1);
    const goesOn = isTyped && isTyping && edits.length === 1 && last?.edits.length === 1 && isSameBox(last.edits[0]!, edits[0]!);
    let now = doc.value;
    for (const edit of edits) {
      back.unshift(...opposite(now, edit));
      now = replay(now, [edit]);
    }
    refused.value = isReadable(doc.value) && !isReadable(now); // the server would say no as well, but without signal only much later
    if (refused.value) return;
    done.value = goesOn ? [...done.value.slice(0, -1), { edits, back: last.back }] : [...done.value, { edits, back }];
    undone.value = [];
    isTyping = isTyped;
    queue(edits, goesOn);
  }

  function undo(): void {
    const step = done.value.at(-1);
    if (!step) return;
    done.value = done.value.slice(0, -1);
    undone.value = [...undone.value, step];
    isTyping = false;
    queue(step.back.filter(edit => isStill(edit, step.edits)));
  }
  function redo(): void {
    const step = undone.value.at(-1);
    if (!step) return;
    undone.value = undone.value.slice(0, -1);
    done.value = [...done.value, step];
    queue(step.edits.filter(edit => isStill(edit, step.back)));
  }
  /** False when somebody else has set the same thing since this step was made, or has moved the same part to another place. Their word stays. */
  function isStill(next: Edit, made: Edit[]): boolean {
    const mine = made.findLast(edit => isSameBox(edit, next) || (edit.do === "move" && next.do === "move" && edit.part === next.part));
    if (mine?.do === "move") return partIn(doc.value!, mine.part)?.home === mine.home;
    return !mine || canonical(opposite(doc.value!, mine)) === canonical([mine]);
  }

  /** goesOn: the last change was a letter in the same box, so this one takes its place if it is still here. */
  function queue(edits: Edit[], goesOn = false): void {
    const last = waiting.value.at(-1), before = goesOn && last && !flying.has(last.id) ? waiting.value.slice(0, -1) : waiting.value;
    waiting.value = [...before, ...edits.map((edit): Sent => ({ ...edit, id: newId("e") }))];
    keep(waiting.value);
    plan(PAUSE);
  }

  /* ---------- what lies on this device ---------- */

  const keep = openDrawer(slug, new Promise<void>(done => { onUnmounted(done); }));
  /** What closed editors of this form have left behind is older than what was changed here, so it goes first. */
  async function takeOver(): Promise<void> {
    const left = await leftBehind(slug), known = new Set(waiting.value.map(({ id }) => id));
    if (!left.length) return;
    waiting.value = [...left.flatMap(({ edits }) => edits.filter(({ id }) => !known.has(id))), ...waiting.value];
    keep(waiting.value, left.map(({ name }) => name));
    plan(PAUSE);
  }

  /* ---------- saving ---------- */

  let clock: ReturnType<typeof setTimeout> | undefined, work: Promise<void> | null = null, isClosed = false;
  let isOld = true; // everything has to be had anew: at the start, and after somebody has published
  let flying = new Set<string>(); // ids of the changes that are on their way

  /** A draft that was closed goes on trying until everything is saved. */
  function plan(ms: number): void {
    clearTimeout(clock);
    if (!isClosed || waiting.value.length) clock = setTimeout(look, ms);
  }
  /** Nobody sees what others do in a window that is not in front. But what was changed there is sent, and at once when somebody leaves it. */
  function look(): void {
    if (document.hidden && !waiting.value.length) return plan(EVERY);
    if (!isClosed) takeOver().catch(() => {}); // nobody waits for it, so that saving works also when the storage does not
    save().catch(() => {});
  }
  document.addEventListener("visibilitychange", look);
  addEventListener("online", look);

  /** Sends all that waits, and gets what others have changed. Rejects with a sentence when that did not work. */
  const save = (): Promise<void> => (work ??= send());
  /** The same, and everything else anew, such as how many answers are saved. */
  function load(): Promise<void> {
    isOld = true;
    return save();
  }

  async function send(): Promise<void> {
    let most = Infinity; // one by one after the server has refused something, to find out which one it is
    try {
      do {
        if (isOld) await getAll();
        else {
          const some = waiting.value.slice(0, most);
          flying = new Set(some.map(({ id }) => id));
          const reply = await post(some);
          if (!reply && some.length > 1) most = 1;
          else if (reply && reply.base !== file.value!.base) isOld = true;
          else {
            forget(flying); // in one go with the next line, or the change would be missing on the screen for a moment
            if (reply && idsOf(reply) !== idsOf(file.value!)) file.value = { ...file.value!, edits: reply.edits };
          }
        }
      } while (isOld || waiting.value.length);
      trouble.value = "";
    } catch (e) {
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
      // After a publish, step by step would lead into the version before it. History leads there instead.
      if (reply.base !== file.value?.base) done.value = undone.value = [];
      forget(new Set(reply.edits.map(({ edit }) => edit.id)));
      file.value = reply;
    } catch (e) {
      isOld = true;
      throw e;
    }
  }
  /** null when the server says no to the changes themselves. It would do so for ever, and everything behind them would wait. */
  async function post(edits: Sent[]): Promise<Draft | null> {
    try {
      return (await call<Draft>("POST", address + "/edits", { edits } satisfies SendEdits)).reply;
    } catch (e) {
      if (!edits.length || !(e instanceof Failed) || !e.ours || ![400, 413].includes(e.status)) throw e;
      refused.value ||= edits.length === 1;
      return null;
    }
  }
  function forget(ids: Set<string>): void {
    const rest = waiting.value.filter(({ id }) => !ids.has(id));
    if (rest.length === waiting.value.length) return;
    waiting.value = rest;
    keep(waiting.value);
  }

  look();
  onUnmounted(() => {
    isClosed = true;
    document.removeEventListener("visibilitychange", look);
    removeEventListener("online", look);
    if (waiting.value.length) look();
    else clearTimeout(clock);
  });

  return {
    slug, file, doc, waiting, trouble, refused,
    canUndo: computed(() => done.value.length > 0), canRedo: computed(() => undone.value.length > 0),
    make, undo, redo, save, load,
  };
}

const idsOf = ({ edits }: Pick<Draft, "edits">) => edits.map(({ edit }) => edit.id).join();
/** One change that nobody can read would break every editor. */
const isReadable = (doc: Doc) => typeof readDoc(doc) !== "string";
const isSameBox = (a: Edit, b: Edit) => a.do === "set" && b.do === "set" && a.part === b.part && a.key === b.key;
