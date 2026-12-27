// One report as the server has it, and what an admin changes in it. Every change is a correction beside the report and is stored at once.
// What the server has not taken yet stays on the screen, and it is sent again whenever the server is asked.
import { computed, ref, shallowReactive, shallowRef } from "vue";
import { isEmpty } from "../../shared/answers.ts";
import type { ReportFile } from "../../shared/api.ts";
import { valueOf, withFixes } from "../../shared/fixes.ts";
import { checkAnswer, questionsOf } from "../../shared/form.ts";
import { canonical, uuid } from "../../shared/text.ts";
import type { Answer, Fix, FixField } from "../../shared/types.ts";
import { placeName } from "../common/lookup.ts";
import { complain, hush, said, say, sentenceOf } from "../common/said.ts";
import { load as loadStatus } from "../common/status.ts";
import { call } from "../phone/api.ts";
import { canDraw } from "../phone/bundle.ts";
import { refreshResults } from "../results/data.ts";
import { path } from "../route.ts";

/** was is what the scout says now. The server writes down who made the correction, and when. */
export const newFix = (report: string, field: FixField, value: Answer, was: Answer): Fix =>
  ({ id: uuid(), report, field, value, was, reason: "", by: "", at: "" });
export const sendFix = (fix: Fix) => call<Fix>("PUT", "/api/admin/fixes/" + fix.id, fix);

/** A correction that stands on the screen, and not in what the server has said last. */
interface Wish {
  fix: Fix;
  problem: string; // why the answer does not fit. It would count as left empty, so it is not sent
  isReady: boolean; // false while somebody is still tapping or typing
  isSent: boolean; // the server may have it, also when no answer has come
  isSaved: boolean; // it has confirmed it, and only the look after that is still missing
}
const PAUSE = 800; // ms; taps on plus and minus that follow each other are one correction

/** Left empty is left empty, however it is written. */
const isSame = (a: Answer, b: Answer): boolean => (isEmpty(a) && isEmpty(b)) || canonical(a) === canonical(b);

export type OpenFile = ReturnType<typeof newFile>;
/** Reports that somebody has left while a change was on its way. */
const left = new Map<string, OpenFile>();
/** So many of them are done. A list that is open looks at the server then. */
export const done = ref(0);
let latest: OpenFile | undefined; // the one on the screen, or the last one that was
/** Whoever comes back to one that was left meanwhile goes on with it and sees that change. */
export function openFile(id: string): OpenFile {
  latest = left.get(id) ?? newFile(id);
  left.delete(id);
  return latest;
}
// Whoever closes the window now would lose what is not saved yet, so the browser asks first.
addEventListener("beforeunload", event => {
  if ([latest, ...left.values()].some(open => open?.unsaved().length)) event.preventDefault();
});

function newFile(id: string) {
  const file = shallowRef<ReportFile | null>(null); // what the server has said last
  const trouble = ref(""); // why there is nothing newer
  const wishes = shallowReactive(new Map<FixField, Wish>());

  /** With everything that was changed here, laid over the report in the same way as on the server. */
  const shown = computed(() =>
    file.value && withFixes(file.value.sent, [...file.value.fixes, ...[...wishes.values()].map(({ fix }) => fix)]));
  /** The form in which the answers are shown. null: the server has none, or this app cannot draw it. */
  const doc = computed(() => (file.value?.version && canDraw(file.value.version) ? file.value.version.doc : null));
  /** A sentence for every answer that does not fit, by question. */
  const problems = computed(() => ({
    ...file.value?.problems,
    ...Object.fromEntries([...wishes].map(([field, { problem }]) => [field.slice(8), problem && problem + ". Not saved."])),
  }));
  const isCorrected = (field: FixField): boolean => !isSame(valueOf(shown.value!.report, field), valueOf(file.value!.sent, field));

  /* ---------- changing ---------- */

  function change(field: FixField, value: Answer, isReady = true): Wish {
    if (!said.value?.isLate) hush(); // "Saved." was about the one before. What comes late is about another report and has to be read
    const item = doc.value && questionsOf(doc.value).find(one => "answers." + one.id === field);
    const fix = newFix(id, field, value, valueOf(file.value!.sent, field));
    const wish = { fix, problem: (item && checkAnswer(item, value)) ?? "", isReady, isSent: false, isSaved: false };
    wishes.set(field, wish);
    if (isReady) void load();
    return wish;
  }
  /** An answer in the form. What is typed waits until somebody leaves the box. */
  function answer(question: string, value: Answer, isTyped: boolean): void {
    const wish = change(`answers.${question}`, value, false);
    if (!isTyped) setTimeout(() => settle([wish]), PAUSE);
  }
  function settle(those: Iterable<Wish> = wishes.values()): void {
    for (const wish of those) wish.isReady = true;
    if (next()) void load();
  }

  /* ---------- storing ---------- */

  const unsaved = (): Wish[] => [...wishes.values()].filter(({ isSaved }) => !isSaved);
  const next = (): Wish | undefined => unsaved().find(({ isReady, problem }) => isReady && !problem);

  let work: Promise<void> | null = null;
  /** Where something was sent since the last look. Nobody here knows what the server has there now, because an answer can get lost. */
  const unsure = new Set<FixField>();
  /** Sends what is ready, one after the other, and gets the report as the server has it then. With nothing to send it only looks. */
  const load = (): Promise<void> => (work ??= run().catch(e => { trouble.value = sentenceOf(e); }).finally(() => { work = null; }));

  async function run(): Promise<void> {
    let isNews = false;
    do {
      const wish = next();
      if (wish && (wish.isSent || !unsure.has(wish.fix.field))) { // the same one once more changes nothing there
        unsure.add(wish.fix.field);
        wish.isSent = true;
        await send(wish.fix);
        wish.isSaved = isNews = true;
      } else {
        file.value = (await call<ReportFile>("GET", "/api/admin/reports/" + id)).reply;
        unsure.clear();
        for (const [field, { isSaved }] of wishes) if (isSaved) isNews = wishes.delete(field); // what was changed once more meanwhile stays
      }
      trouble.value = "";
    } while (next() || (unsure.size && !left.has(id))); // whoever has gone on needs no look at this report any more
    // Not before all of it is saved. And not where it would sound as if something else were: on a form, in the editor, on another report, or
    // while yet another one is still on its way.
    const isAll = unsaved().every(({ problem }) => problem); // what does not fit says so itself
    const isElsewhere = left.has(id) && (left.size > 1 || /^\/(fill|edit|reports)\/./.test(path.value));
    if (isNews && isAll && !isElsewhere && !said.value?.isProblem) say("Saved.");
  }

  async function send(fix: Fix): Promise<void> {
    const { sent, now, counted, fixes, asks } = file.value!, { field, value } = fix;
    const those = fixes.filter(one => one.field === field && !one.undone), before = field === "counted" ? counted : valueOf(now, field);
    // It is as the scout has said it, so no correction is needed. The latest one counts, so it goes last.
    if (isSame(value, valueOf(sent, field))) for (const one of those) await sendFix({ ...one, undone: true });
    // The same value again is a decision when the scout has contradicted it.
    else if (!isSame(value, before) || those.some(one => asks.includes(one.id))) await sendFix(fix);
  }

  /** The screen goes away. What was changed last is still sent, and when that does not work, the next screen says so. */
  async function leave(): Promise<void> {
    settle();
    if (!wishes.size) return;
    left.set(id, me);
    await work;
    if (next()) await load(); // one lost call is no lost change. And when it was only a look, nothing of this was sent yet
    if (!left.delete(id)) return; // whoever has come back reads it there
    done.value++; // the next screen has asked the server before all of this was there
    void loadStatus();
    void refreshResults();
    const lost = unsaved().length, isOne = lost === 1;
    if (!lost) return;
    const before = said.value?.isProblem ? said.value.text + " " : ""; // another report has lost something, too
    complain(new Error(before + "Your last " + (isOne ? "change" : "changes") + " to " + placeName(file.value!.sent) + (isOne ? " was" : " were")
      + " not saved. " + (trouble.value || (isOne ? "It does not fit." : "They do not fit."))), true);
    wishes.clear(); // or the pause after the last tap would still send them, over what somebody has changed since
  }

  const me = { file, trouble, wishes, unsaved, shown, doc, problems, isCorrected, change, answer, settle, load, leave };
  return me;
}
