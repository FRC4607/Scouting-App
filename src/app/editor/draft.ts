// The draft of one form, one result screen or the look, as this editor shows it: what the server has, and on top of it what was changed here
// and is not saved yet. Every change is sent by itself a moment later, and what others change comes in every few seconds.
import { computed, onUnmounted, ref, shallowRef } from "vue";
import { AT_ONCE } from "../../shared/api.ts";
import type { DesignFile, Draft, Made, SendEdits } from "../../shared/api.ts";
import { readDoc, titleOf } from "../../shared/doc.ts";
import { replay, type Edit, type Sent } from "../../shared/draft.ts";
import { isSame, newId } from "../../shared/text.ts";
import type { Doc, Version } from "../../shared/types.ts";
import { complain, sentenceOf } from "../common/said.ts";
import { call, Failed } from "../phone/api.ts";
import { isGone, leftBehind, openDrawer, tellGone } from "./drawer.ts";
import { isSameBox, useUndo } from "./undo.ts";

const PAUSE = 600; // ms after the last change until it is sent
const EVERY = 10_000; // ms between two looks at what others have changed, and between two tries without signal

export type OpenDraft = ReturnType<typeof openDraft>;

/** Call it in the setup of a component. The draft is closed together with it. me is the name of the admin who works here. */
export function openDraft(slug: string, me: string) {
  const address = "/api/admin/designs/" + slug;
  const file = shallowRef<DesignFile | null>(null); // as the server gave it last
  const waiting = shallowRef<Sent[]>([]); // changes it has not confirmed yet, the oldest first
  const trouble = ref(""); // why there is nothing to show, or why the changes are not saved yet
  const refused = ref(0); // so many could not be taken since the last good change, so they are gone again

  /** Everything that comes on top of the version it stands on. */
  const inDraft = (): Edit[] => [...(file.value?.edits ?? []).map(({ edit }) => edit), ...waiting.value];
  const doc = computed(() => file.value && replay(file.value.doc, inDraft()));

  /* ---------- changing ---------- */

  const { add, ...undo } = useUndo({ name: () => me + " " + file.value?.id, doc: () => doc.value!, edits: inDraft, put: queue });

  /** Makes changes that belong together. isTyped: somebody types them letter by letter. */
  function make(edits: Edit[], isTyped = false): void {
    if (!doc.value || !edits.length) return;
    // The server would say no as well, but without signal only much later.
    const next = readDoc(replay(doc.value, edits));
    const isGood = !isReadable(doc.value) || typeof next !== "string";
    refused.value = isGood ? 0 : 1;
    if (!isGood) return complain(new Error(next + "."));
    add(edits, isTyped);
  }

  /** goesOn: the last change was a letter in the same box, so this one takes its place if it is still here. */
  function queue(edits: Edit[], goesOn = false): void {
    const last = waiting.value.at(-1), isReplaced = goesOn && last && isSameBox(last, edits[0]!) && !tried.has(last.id);
    const before = isReplaced ? waiting.value.slice(0, -1) : waiting.value;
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
  const tried = new Set<string>(); // ids of all changes that were ever on their way. They can still arrive long after the app has given up waiting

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
          const some = waiting.value.slice(0, most), ids = new Set(some.map(({ id }) => id));
          for (const id of ids) tried.add(id);
          const reply = await post(some), now = file.value!;
          if (!reply && some.length > 1) most = 1;
          else if (reply && reply.base !== now.base) isOld = true;
          else take(reply?.edits && idsOf(reply.edits) !== idsOf(now.edits) ? { ...now, edits: reply.edits } : now, ids);
        }
      } while (isOld || waiting.value.length);
      trouble.value = "";
    } catch (e) {
      if (isGone(e)) leave();
      trouble.value = sentenceOf(e);
      throw e;
    } finally {
      work = null;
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
      if (edits.length === 1) {
        refused.value++;
        complain(e); // the frame says that it is gone again, and this says why
      }
      return null;
    }
  }
  /**
   * In one go, or a change would be missing on the screen for a moment. What the server has had and has no more, although nobody has
   * published, is missing in a backup that was put back. So it waits again. The ids make sure that it counts once.
   */
  function take(next: DesignFile, confirmed: Set<string>): void {
    const has = new Set(next.edits.map(({ edit }) => edit.id)), { base = null, edits = [] } = file.value ?? {};
    const numberOf = (version: string | null) => next.versions.find(({ id }) => id === version)?.number ?? 0;
    // After a backup an older version is live. The one of this editor is lost then, or a phone was faster and has brought it back already.
    const isPublished = base !== next.base && (base === null || (numberOf(base) > 0 && numberOf(next.base) > numberOf(base)));
    const lost = isPublished ? [] : edits.map(({ edit }) => edit).filter(({ id }) => !has.has(id));
    const rest = waiting.value.filter(({ id }) => !confirmed.has(id));
    file.value = next;
    if (!lost.length && rest.length === waiting.value.length) return;
    waiting.value = [...lost, ...rest];
    void keep();
  }
  /**
   * This version was published here, with these changes in it. It shows at once, or everything here would go on about changes that are live already
   * until the next answer comes. That one brings what only the server knows, such as the new columns.
   */
  function goLive({ id, number, doc, note, by, at }: Version, published: string[]): void {
    const now = file.value!;
    if (now.versions.some(one => one.id === id)) return; // an answer that was faster has brought it already, and maybe a newer one too
    const edits = now.edits.filter(({ edit }) => !published.includes(edit.id));
    file.value = { ...now, base: id, doc, versions: [{ id, number, note, by, at }, ...now.versions], edits };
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

  return { slug, file, doc, waiting, trouble, refused, isKept, make, load, goLive, ...undo };
}

const idsOf = (edits: Made[]) => edits.map(({ edit }) => edit.id).join();
/** One change that nobody can read would break every editor. */
const isReadable = (doc: Doc) => typeof readDoc(doc) !== "string";
