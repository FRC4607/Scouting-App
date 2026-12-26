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
import { complain, hush, say, sentenceOf } from "../common/said.ts";
import { call } from "../phone/api.ts";
import { canDraw } from "../phone/bundle.ts";
import { path } from "../route.ts";

/** was is what the scout says now. The server writes down who made the correction, and when. */
export const newFix = (report: string, field: FixField, value: Answer, was: Answer): Fix =>
  ({ id: uuid(), report, field, value, was, reason: "", by: "", at: "" });
export const sendFix = (fix: Fix) => call<Fix>("PUT", "/api/admin/fixes/" + fix.id, fix);

/** A correction that stands on the screen and not on the server yet. */
interface Wish {
  fix: Fix;
  problem: string; // why the answer does not fit. It would count as left empty, so it is not sent
  isReady: boolean; // false while somebody is still tapping or typing
}
const PAUSE = 800; // ms; taps on plus and minus that follow each other are one correction

/** Left empty is left empty, however it is written. */
const isSame = (a: Answer, b: Answer): boolean => (isEmpty(a) && isEmpty(b)) || canonical(a) === canonical(b);

export type OpenFile = ReturnType<typeof openFile>;

export function openFile(id: string) {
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
    hush(); // "Saved." was about the one before
    const item = doc.value && questionsOf(doc.value).find(one => "answers." + one.id === field);
    const fix = newFix(id, field, value, valueOf(file.value!.sent, field));
    const wish = { fix, problem: (item && checkAnswer(item, value)) ?? "", isReady };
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

  const next = (): Wish | undefined => [...wishes.values()].find(({ isReady, problem }) => isReady && !problem);

  let work: Promise<void> | null = null;
  /** Sends what is ready, one after the other, and gets the report as the server has it then. With nothing to send it only looks. */
  const load = (): Promise<void> => (work ??= run().catch(e => { trouble.value = sentenceOf(e); }).finally(() => { work = null; }));

  async function run(): Promise<void> {
    let isSaved = false;
    do {
      const wish = next();
      if (wish) await send(wish.fix);
      file.value = (await call<ReportFile>("GET", "/api/admin/reports/" + id)).reply;
      trouble.value = "";
      if (wish && wishes.get(wish.fix.field) === wish) wishes.delete(wish.fix.field); // or it was changed once more meanwhile
      isSaved ||= !!wish;
    } while (next());
    if (isSaved && !path.value.startsWith("/fill/")) say("Saved."); // on a form it would sound as if that report were saved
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
    await work;
    if (!wishes.size) return;
    complain(new Error("Your last change to " + placeName(file.value!.sent) + " was not saved. " + (trouble.value || "It does not fit.")));
  }

  return { file, trouble, wishes, shown, doc, problems, isCorrected, change, answer, settle, load, leave };
}
