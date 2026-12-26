// The report that the form screen shows. An answer changes here at once and is stored on the phone right after.
import { ref, shallowRef, watch } from "vue";
import { canonical } from "../../shared/text.ts";
import type { Answer, FormDoc, Report } from "../../shared/types.ts";
import { sentenceOf } from "../common/said.ts";
import { keepPhoto } from "../phone/photos.ts";
import { ChangedElsewhere, drop, keepDraft, kept, saveReport, versionOf, type Kept } from "../phone/queue.ts";
import { freshlyUntapped } from "../phone/states.ts";
import { asSaved, askFirst, isUntouched, withReply, type Ask, type Reply } from "./askFirst.ts";

/** By report: photos that are still being made smaller, also when the scout has left the form meanwhile. */
const inWork = new Map<string, Set<Promise<string>>>();

export function openReport(id: string) {
  const doc = shallowRef<FormDoc | null>(null); // the form as it was when this report was started
  const report = ref<Report | null>(null); // the copy on the screen
  const isDraft = ref(false); // false when a saved report is only read
  const wasSaved = ref(false); // true for a saved report, also while the scout corrects it
  const page = ref(0);
  const taps = ref<Kept["taps"]>([]);

  const cannotOpen = ref(""); // why there is nothing to show
  const notStored = ref(""); // why the latest change is not on the phone yet
  const isOld = ref(""); // another window has changed or closed this report

  let saved: Report | null = null;
  let isClosed = false;

  /** Shows what is stored now: the draft, or the saved report when nothing is being changed. */
  async function load(): Promise<void> {
    try {
      const version = await versionOf(id), found = kept.value.find(k => k.id === id)!;
      doc.value = version.doc;
      report.value = structuredClone(found.draft ?? found.report);
      isDraft.value = found.draft !== null;
      wasSaved.value = found.report !== null;
      page.value = found.page;
      taps.value = structuredClone(found.taps);
      saved = found.report;
      cannotOpen.value = notStored.value = isOld.value = "";
    } catch (problem) {
      cannotOpen.value = sentenceOf(problem);
    }
  }

  /* ---------- storing ---------- */

  let latest = 0;

  /** Every call stores everything, so only the latest one can say whether something is missing on the phone. */
  async function store(): Promise<void> {
    const mine = ++latest, now = { id, draft: report.value, page: page.value, taps: taps.value };
    const problem: unknown = await keepDraft(now).then(() => null, e => e);
    if (mine !== latest || isClosed) return;
    isOld.value = problem instanceof ChangedElsewhere ? problem.message : "";
    notStored.value = problem && !isOld.value ? sentenceOf(problem) : "";
  }

  /* ---------- answers ---------- */

  const isOnBigPage = (question: string) => doc.value!.pages.some(p => p.big && p.items.some(item => item.id === question));

  function answer(question: string, value: Answer): void {
    const { answers, untapped } = report.value!;
    // Undo stands below the big buttons. It has to know every change of their counts, also one from the last page.
    if (isOnBigPage(question)) taps.value.push([question, answers[question] ?? null]);
    answers[question] = value;
    report.value!.untapped = untapped.filter(other => other !== question);
    void store();
  }

  function undo(): void {
    const last = taps.value.pop();
    if (!last) return;
    const [question, before] = last, { answers, untapped } = report.value!;
    answers[question] = before;
    // With its first tap taken back, a question is as untouched as it was before.
    const atStart = saved?.untapped ?? freshlyUntapped(doc.value!), isTapped = taps.value.some(([other]) => other === question);
    report.value!.untapped = atStart.filter(id => untapped.includes(id) || (id === question && !isTapped));
    void store();
  }

  /** Match, robot, scout, or whether it played at all. */
  function change(part: Partial<Report>): void {
    report.value = { ...report.value!, ...part };
    void store();
  }
  function turnTo(n: number): void {
    page.value = n;
    if (isDraft.value) void store();
  }

  /* ---------- photos ---------- */

  const photos = inWork.get(id) ?? new Set();
  inWork.set(id, photos);

  function addPhoto(file: Blob, question: string): Promise<string> {
    const work: Promise<string> = keepPhoto(file, { report: id, question }).then(photo => {
      const before = report.value!.answers[question], list = Array.isArray(before) ? before : [];
      // The stored draft has it already. When the scout has left the form or opened it again meanwhile, that is enough.
      if (!isClosed && !list.includes(photo)) answer(question, [...list, photo]);
      return photo;
    }).catch(problem => {
      if (problem instanceof ChangedElsewhere) isOld.value = problem.message; // as after any other answer
      throw problem;
    }).finally(() => photos.delete(work));
    photos.add(work);
    return work;
  }
  /** Resolves when none is being made any more. Rejects with a sentence when one of them did not work. */
  async function photosDone(): Promise<void> {
    while (photos.size) await Promise.all(photos);
  }

  /* ---------- closing ---------- */

  const content = ({ revision, savedAt, ...rest }: Report) => canonical(rest);

  /**
   * A form that was only looked at leaves nothing behind. Both copies are asked: the one on the screen has taps that are still
   * on their way to a slow storage, and the stored one may have changed in another window.
   */
  async function close(): Promise<void> {
    isClosed = true;
    const stored = kept.value.find(k => k.id === id)?.draft, shown = report.value;
    if (!stored || !shown || photos.size) return;
    const isSame = (one: Report) => (saved ? content(one) === content(saved) : isUntouched(doc.value!, one));
    if (isSame(stored) && isSame(shown)) await drop(id);
  }

  return {
    doc, report, isDraft, wasSaved, page, taps, cannotOpen, notStored, isOld,
    load, store, answer, undo, change, turnTo, addPhoto, photosDone, close,
  };
}

/* ---------- Save ---------- */

/**
 * What happens between the tap on Save and the next screen: photos get ready, one question at most, and then the disk.
 * done is called only when the browser has confirmed that the report is on the disk of this phone.
 */
export function saving(id: string, open: ReturnType<typeof openReport>, done: () => void) {
  const { doc, report, isOld } = open;
  const ask = ref<Ask | null>(null);
  const want = ref<string[]>([]); // required questions that were empty when the scout wanted to save
  const isSaving = ref(false);
  const problem = ref(""); // why it is not saved; then nothing is closed
  watch(report, () => { problem.value = ""; }, { deep: true }); // the scout has gone on, so it is an old story

  async function save(reply?: Reply): Promise<void> {
    if (isSaving.value) return;
    isSaving.value = true;
    problem.value = "";
    try {
      await open.photosDone(); // a photo that is still being made smaller is an answer too
      ask.value = reply ? null : askFirst(doc.value!, report.value!);
      want.value = ask.value?.empty ?? [];
      if (reply) report.value = withReply(doc.value!, report.value!, reply);
      if (!ask.value) {
        await saveReport(id, asSaved(doc.value!, report.value!));
        done();
      }
    } catch (e) {
      if (e instanceof ChangedElsewhere) isOld.value = e.message;
      else problem.value = sentenceOf(e);
    }
    isSaving.value = false;
  }

  /** The scout goes on filling in, where the first answer is missing. */
  function goOn(turnTo: (page: number) => void): void {
    ask.value = null;
    const first = doc.value!.pages.findIndex(page => page.items.some(item => want.value.includes(item.id)));
    if (first >= 0) turnTo(first);
  }

  return { ask, want, isSaving, problem, save, goOn };
}
