// The reports on this phone: on disk, in memory and in every open window. And which match was skipped.
import { ref, shallowRef } from "vue";
import type { Answer, Report } from "../../shared/types.ts";
import { read, write, type Desk } from "./store.ts";
import { onNews, tell, THIS_WINDOW } from "./windows.ts";

/** What is known about one report. Only facts and numbers. What state it is in is worked out from them in states.ts. */
export interface Entry {
  id: string;
  order: number; // higher for every new entry; a clock may jump, this does not
  ends: string; // last day of its event
  report: Report | null; // the last save
  hash: string; // of that report
  sent: SentReport | null; // what the server confirmed
  theirs: number; // the highest revision the server named; more than ours when it holds a newer copy
  aside: string | null; // the server has it, but a person has to look at it
  draft: Report | null; // the working copy
  edit: string; // a new mark with every change of the draft: window, then a number
  page: number;
  taps: [question: string, before: Answer][];
  photos: Photo[]; // of the report and of the draft, after a save in the order of the questions
}
/** The server said that it has something. */
export interface Proof {
  store: string; // which server: the id changes when a backup is put back
  at: string | null; // by the clock of the server
}
interface SentReport extends Proof {
  revision: number;
  hash: string;
}
export interface Photo {
  id: string;
  question: string;
  label: string; // of the question, so that a scout knows which picture is meant
  sha256: string;
  sent: Proof | null;
  refused: number; // how often the server said no to these bytes
}

export const entries = shallowRef<Entry[]>([]); // newest first
export const photosHere = shallowRef<ReadonlySet<string>>(new Set()); // pictures whose bytes are on this phone
export const find = (id: string): Entry | undefined => entries.value.find(e => e.id === id);

/* ---------- reading ---------- */

let loading: Promise<void> | null = null;

/** Everything that uses entries waits for this first. */
export function load(): Promise<void> {
  loading ??= loadAgain();
  loading.catch(() => { loading = null; });
  return loading;
}

export async function loadAgain(): Promise<void> {
  const [all, here] = await read(d => Promise.all([d.all<Entry>("reports"), d.keys("photos")]));
  entries.value = all.sort((a, b) => b.order - a.order);
  photosHere.value = new Set(here);
}

/** When it cannot be read now, the next pass reads everything again. */
async function readOne(id: string): Promise<void> {
  const [entry, here] = await read(d => Promise.all([d.get<Entry>("reports", id), d.keys("photos")]));
  remember(id, entry ?? null, here);
}
onNews(news => { if ("report" in news) readOne(news.report).catch(() => {}); });

/** Puts what is on disk into memory, where the screens see it. */
export function remember(id: string, entry: Entry | null, here: Iterable<string>): void {
  const others = entries.value.filter(e => e.id !== id);
  entries.value = (entry ? [...others, entry] : others).sort((a, b) => b.order - a.order);
  photosHere.value = new Set(here);
}

/* ---------- changing ---------- */

type Work = (entry: Entry | undefined, desk: Desk) => Entry | null | undefined | Promise<Entry | null | undefined>;
interface How {
  strict?: boolean; // resolves only when it is on disk
  picture?: { id: string; bytes: ArrayBuffer }; // stored in the same step
}

/**
 * The only way to change an entry: read, change and write in one step, so nobody gets in between. Without an entry it is taken away.
 * Pictures it does not name any more go with the same step.
 */
export async function rewrite(id: string, work: Work, { strict = false, picture }: How = {}): Promise<void> {
  const [entry, here] = await write(async d => {
    const [old, keys] = await Promise.all([d.get<Entry>("reports", id), d.keys("photos")]), here = new Set(keys);
    const next = (await work(old, d)) ?? null;
    if (picture) {
      d.put("photos", picture.id, picture.bytes);
      here.add(picture.id);
    }
    for (const photo of old?.photos ?? []) {
      if (next?.photos.some(p => p.id === photo.id)) continue;
      d.remove("photos", photo.id);
      here.delete(photo.id);
    }
    if (!next) d.remove("reports", id);
    else if (next !== old) d.put("reports", id, next);
    return [next, here] as const;
  }, strict ? "strict" : "relaxed");
  remember(id, entry, here);
  tell({ report: id });
}

/**
 * Writes down what the server said. On a full phone it is only remembered until the app closes. That is enough,
 * because the server says it again at the next contact, and a full phone must still be able to send.
 */
export async function note(id: string, work: (entry: Entry) => Entry): Promise<void> {
  try {
    await rewrite(id, entry => entry && work(entry));
  } catch {
    const entry = find(id);
    if (entry) remember(id, work(entry), photosHere.value);
  }
}

/* ---------- one draft, several windows ---------- */

/** The stored draft is not the one this window shows. The screen opens it again: versionOf(id), then the draft from `kept`. */
export class ChangedElsewhere extends Error {}

let marks = 0;
/** Every change of a draft gets a new mark, so that another window notices. */
export const newMark = (): string => THIS_WINDOW + ":" + ++marks;

const shown = new Map<string, string>(); // by report: the mark its draft had when this window opened it

/** This window opens the draft and shows it as it is stored now. */
export function startShowing(id: string): void {
  shown.set(id, find(id)?.edit ?? "");
}

/** The entry, if this window shows its draft as it is stored. Throws otherwise, so that nobody overwrites what he has not seen. */
export function shownHere(entry: Entry | undefined): Entry & { draft: Report } {
  if (!entry?.draft) throw new ChangedElsewhere("This form is already closed. Open the report again to change it.");
  mustHaveSeen(entry, shown.get(entry.id));
  return entry as Entry & { draft: Report };
}

/** Throws when another window has changed the draft since. seen is the mark it had when this window last looked at it. */
export function mustHaveSeen(entry: Entry, seen: string | undefined): void {
  const isFromHere = entry.edit.startsWith(THIS_WINDOW + ":");
  if (isFromHere || entry.edit === seen) return;
  throw new ChangedElsewhere("This form was changed in another window. Open it again to go on with the newest answers.");
}

/* ---------- skipped matches ---------- */

type Skipped = Record<string, string | null>; // by event
/** The match this phone has skipped last. Together with the reports it says which one comes next, see lastMatch in queue.ts. */
export const skipped = ref<Skipped>({});

export async function putSkipped(event: string, match: string | null): Promise<void> {
  await write(async d => d.put("kv", "skipped", { ...(await d.get<Skipped>("kv", "skipped")), [event]: match }));
  await readSkipped();
  tell({ skipped: true });
}

/** When it cannot be read, nothing has to stop. The scout picks the match from the list. */
export async function readSkipped(): Promise<void> {
  skipped.value = (await read(d => d.get<Skipped>("kv", "skipped")).catch(() => undefined)) ?? skipped.value;
}
onNews(news => { if ("skipped" in news) void readSkipped(); });
