// What the screens use for reports. Everything else happens by itself, in the files behind this one:
//   store.ts     the storage of the phone, and the room in it that is kept for reports
//   entries.ts   the reports in memory, in every open window, and which match was skipped
//   states.ts    works out what state a report is in
//   photos.ts    pictures
//   sending.ts   sends what is saved; compare.ts asks the server what it lacks; windows.ts lets only one window send
//   bundle.ts    joining, the forms and the schedule; update.ts new versions of the app
//
// A form screen does this:
// 1. id = await begin(form, place) for a new report, or await change(id) for a saved one.
// 2. version = await versionOf(id). Then it takes a copy of the draft, the page and the taps from `kept`.
// 3. After every tap and every change of the page: await keepDraft({ id, draft, page, taps }).
//    When that throws, the scout reads the sentence. When it was ChangedElsewhere, the screen goes back to step 2.
// 4. await saveReport(id, draft). Only when that has resolved is it true that the report is saved on this phone.
import { computed, type ComputedRef, type Ref, type ShallowRef } from "vue";
import type { Design } from "../../shared/api.ts";
import { startAnswers } from "../../shared/form.ts";
import { canonical, clean, hashOf, uuid } from "../../shared/text.ts";
import type { FormDoc, Report, Seat, Version } from "../../shared/types.ts";
import { online } from "./api.ts";
import { bundle, canDraw, joinAgain, matchForm } from "./bundle.ts";
import { allAgreed } from "./compare.ts";
import { ChangedElsewhere, entries, find, load, mustHaveSeen, newMark, photosHere, remember, rewrite } from "./entries.ts";
import { putSkipped, shownHere, skipped, startShowing, type Entry } from "./entries.ts";
import { allMade, allSeen, photosOf, withUnseen } from "./photos.ts";
import { busy, failures, send, sending } from "./sending.ts";
import { countOf, freshlyUntapped, keptOf, savedPhotos, type Kept } from "./states.ts";
import { read, write, type Desk } from "./store.ts";
import { tell } from "./windows.ts";
export { ChangedElsewhere, joinAgain, send };
export type { Kept } from "./states.ts";

export interface Place {
  match: string | null;
  team: string | null;
  seat: Seat | null;
}

/** Everything on this phone, newest first. Filled as soon as `session` is no longer "loading". */
export const kept: ShallowRef<Kept[]> = computed(() =>
  entries.value.map(e => keptOf(e, { here: photosHere.value, sending: sending.value, failures: failures.value })));

/* ---------- how sending is going ---------- */

const counts = computed(() => countOf(entries.value, photosHere.value));
/** How many reports and photos the server does not have yet. */
export const waiting = computed(() => counts.value.waiting);

/** The server has confirmed everything that is saved. */
export const allSent = computed(() =>
  !joinAgain.value && online.value && !counts.value.waiting && !counts.value.attention && allAgreed());

/** What the chip at the top of every screen says: is everything sent, and if not, what is missing. */
export const chip: ComputedRef<{ tone: "ok" | "wait" | "send" | "stop"; text: string }> = computed(() => {
  const { waiting, attention, unfinished } = counts.value;
  if (joinAgain.value) return { tone: "stop", text: "Join again to send" };
  if (attention) return { tone: "stop", text: attention + (attention === 1 ? " needs attention" : " need attention") };
  if (waiting) return busy.value ? { tone: "send", text: "Sending " + waiting } : { tone: "wait", text: waiting + " waiting" };
  if (!online.value) return { tone: "wait", text: "No signal" };
  if (!allAgreed()) return { tone: "send", text: "Checking" };
  // Nothing sends it, so somebody who only waits for "All sent" would leave it behind.
  return unfinished ? { tone: "wait", text: unfinished + " not finished" } : { tone: "ok", text: "All sent" };
});

/* ---------- filling in ---------- */

/** Starts a report and gives its id. Goes on with an unfinished one for the same place, on the version it was started with. */
export async function begin(form: Design, place: Place): Promise<string> {
  await load();
  const { event, me } = bundle.value ?? {};
  if (!event || !me) throw new Error("No event is active yet. An admin has to choose one first.");
  const version = plain(form.live) as Version<FormDoc>, draft = firstDraft(form, version.doc, place, event.key, me.name);
  const [entry, here] = await write(async d => {
    const all = await d.all<Entry>("reports"), keys = await d.keys("photos");
    const old = all.find(e => e.draft?.form === form.id && e.draft.event === event.key && isSamePlace(e.draft, place));
    const order = Math.max(0, ...all.map(e => e.order)) + 1;
    const fresh: Entry = {
      id: draft.id, order, ends: event.ends, report: null, hash: "", sent: null, theirs: 0, aside: null,
      draft, edit: newMark(), page: 0, taps: [], photos: [],
    };
    if (!old) {
      d.put("reports", fresh.id, fresh);
      d.put("versions", version.id, version);
    }
    return [old ?? fresh, keys] as const;
  });
  remember(entry.id, entry, here);
  tell({ report: entry.id });
  shows(entry.id);
  return entry.id;
}

function firstDraft(form: Design, doc: FormDoc, { match, team, seat }: Place, event: string, scout: string): Report {
  return {
    id: uuid(), form: form.id, version: form.live.id, revision: 1, event, match, team, seat, scout,
    outcome: "played", answers: startAnswers(doc), untapped: freshlyUntapped(doc), startedAt: new Date().toISOString(), savedAt: "",
  };
}

/** The team is not compared when there is a seat, because the scout may have typed another one. */
function isSamePlace(r: Report, place: Place): boolean {
  return r.match === place.match && r.seat === place.seat && (r.seat !== null || r.team === place.team);
}

/** The form as it was when this report was started. A screen calls it whenever it opens a draft, and then takes the draft from `kept`. */
export async function versionOf(id: string): Promise<Version<FormDoc>> {
  await load();
  const entry = find(id), report = entry?.draft ?? entry?.report;
  const version = report && (await read(d => d.get<Version<FormDoc>>("versions", report.version)));
  if (!version) throw new Error("This report is not on this phone any more.");
  if (!canDraw(version)) throw new Error("This form needs a newer version of the app. Go to Scout and update it.");
  shows(id);
  return version;
}

/** The screen has the stored draft from now on, with all of its photos. */
function shows(id: string): void {
  startShowing(id);
  allSeen(id);
}

/** Stores the draft as it is now. For every tap and every change of the page. Rejects with a sentence when it is not stored. */
export async function keepDraft({ id, draft, page, taps }: Pick<Kept, "id" | "draft" | "page" | "taps">): Promise<void> {
  if (!draft) return;
  const now = copyOf(draft), log = plain(taps);
  await rewrite(id, old => {
    if (old && !old.draft && old.report && hasSameAnswers(old.report, now)) return old; // a late write after Save
    const entry = shownHere(old), next = { ...entry, draft: { ...withUnseen(now), revision: entry.draft.revision }, page, taps: log };
    const isSame = canonical(next) === canonical(entry); // then another window that shows the same draft need not hear of it
    return isSame ? entry : { ...next, edit: newMark() };
  });
}

/** Without the wrapping of Vue, which cannot be stored. */
const plain = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** An answer that is undefined was asked and left empty. Without this its key would be gone, and that means "not asked". */
function copyOf(draft: Report): Report {
  const answers = Object.fromEntries(Object.entries(draft.answers).map(([question, answer]) => [question, answer ?? null]));
  return plain({ ...draft, answers });
}
function hasSameAnswers(a: Report, b: Report): boolean {
  const plainly = (r: Report) => canonical({ ...clean(r), revision: 0, savedAt: "" });
  return plainly(a) === plainly(b);
}

/* ---------- saving ---------- */

const saving = new Map<string, Promise<void>>();

/**
 * Resolves when the report is on disk, and then sends it. Waits for photos that are still being made smaller.
 * Rejects with a sentence when something did not work. Then nothing is closed, and the draft is still there.
 */
export async function saveReport(id: string, draft: Report): Promise<void> {
  const { page = 0, taps = [] } = find(id) ?? {};
  await keepDraft({ id, draft, page, taps });
  if (!saving.has(id)) saving.set(id, finish(id).finally(() => saving.delete(id)));
  await saving.get(id); // Save tapped twice is one save
  send();
}

async function finish(id: string): Promise<void> {
  if (!find(id)?.draft) return; // saved before, with the same answers
  await allMade(id);
  for (;;) {
    const { draft, edit, theirs } = shownHere(find(id));
    const report = clean({ ...draft, revision: Math.max(draft.revision, theirs + 1), savedAt: new Date().toISOString() });
    const hash = await hashOf(report);
    await rewrite(id, (entry, d) => (entry?.edit === edit ? closed(entry, report, hash, d) : entry), { strict: true });
    if (find(id)?.hash === hash) return;
    // Another tap was stored while the hash was worked out. Once more, with that tap.
  }
}

/** The draft has become the report. */
async function closed(entry: Entry, report: Report, hash: string, d: Desk): Promise<Entry> {
  const form = await d.get<Version<FormDoc>>("versions", report.version);
  const photos = form ? photosOf(report, form.doc, entry.photos) : entry.photos;
  return { ...entry, report, hash, photos, draft: null, edit: newMark(), page: 0, taps: [], aside: null };
}

/* ---------- afterwards ---------- */

/** Opens a saved report again. The saved one stays as it is until the change is saved. */
export async function change(id: string): Promise<void> {
  await load();
  await rewrite(id, entry => {
    if (!entry?.report || entry.draft) return entry; // goes on with a change that was started before
    return { ...entry, draft: { ...entry.report, revision: entry.report.revision + 1 }, page: 0, taps: [], edit: newMark() };
  });
  shows(id);
}

/** The scout takes a saved report back, for example one that was only a try. The server keeps it and does not count it. */
export async function takeBack(id: string): Promise<void> {
  await change(id);
  await saveReport(id, { ...find(id)!.draft!, takenBack: true });
}

/** Throws a draft away, but only as this window knows it. A saved report stays, and so do its photos. */
export async function drop(id: string): Promise<void> {
  await load();
  const seen = find(id)?.edit;
  await rewrite(id, entry => {
    if (entry) mustHaveSeen(entry, seen);
    return entry?.report && { ...entry, draft: null, page: 0, taps: [], photos: savedPhotos(entry), edit: newMark() };
  });
}

/* ---------- which match comes next ---------- */

/** The scout skips a match, or takes that back with the last match from before. null is the time before the first one. */
export async function skip(match: string | null): Promise<void> {
  const event = bundle.value?.event;
  if (event) await putSkipped(event.key, match);
}

/** Reports of the match form at the active event. Only they say how far a scout is, because a ranking can be saved hours after its match. */
const scouted = computed(() => entries.value.flatMap(({ report }) =>
  (report && !report.takenBack && report.form === matchForm.value?.id && report.event === bundle.value?.event?.key ? [report] : [])));

/**
 * The match on the schedule after which this phone goes on: the last one it has saved or skipped, in the order of play.
 * So a missed match that is typed in later takes nobody back. And a report that is moved to another match takes the scout along.
 */
export const lastMatch: Ref<string | null> = computed(() => {
  const { event } = bundle.value ?? {}, done = new Set([event && skipped.value[event.key], ...scouted.value.map(r => r.match)]);
  return event?.matches.findLast(m => done.has(m.key))?.key ?? null;
});
/** When this phone began its latest report about a match, in seconds since 1970. */
export const lastStart: Ref<number> = computed(() => Math.max(0, ...scouted.value.map(r => Date.parse(r.startedAt) / 1000)));
