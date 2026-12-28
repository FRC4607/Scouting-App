// Sends what is saved, one thing at a time, and believes only what the server confirms.
import { ref, shallowRef, watch } from "vue";
import { PHOTO_HEADERS } from "../../shared/api.ts";
import type { HandBack, HelloReply, PhotoReceipt, Receipt, SendReport, VersionReceipt } from "../../shared/api.ts";
import type { Version } from "../../shared/types.ts";
import { call, Failed, mustJoin, online } from "./api.ts";
import { bundle, joinAgain, refresh, session } from "./bundle.ts";
import { compare, proofFrom, tidy } from "./compare.ts";
import { entries, loadAgain, note, photosHere, rewrite, type Entry, type Photo } from "./entries.ts";
import { countOf, isLost, isSent, savedPhotos } from "./states.ts";
import { read } from "./store.ts";
import { waits } from "./waits.ts";
import { alone } from "./windows.ts";

export const sending = ref<string | null>(null); // id of the report or photo on its way
export const busy = ref(false); // the server is there, and there is something to send
/** By id: how often the server could not take it since the app was opened. Replaced as a whole, so that hundreds of reports stay quick. */
export const failures = shallowRef<ReadonlyMap<string, number>>(new Map());

/* ---------- when ---------- */

let pause = waits.retry, timer: ReturnType<typeof setTimeout> | undefined;
let waitingForTurn = false;
let isCalm = false; // nothing is left to do, and the next look at the server is minutes away
let lostAt = -Infinity; // when another call than those of a pass got lost last, in ms since the app was opened

/** Try now. */
export function send(): void {
  pause = waits.retry;
  void run();
}

async function run(): Promise<void> {
  if (waitingForTurn || session.value !== "ready") return; // the pass that waits for its turn will see everything
  waitingForTurn = true;
  isCalm = false;
  clearTimeout(timer);
  let calm = false, began = false;
  try {
    await alone(async stop => {
      began = true;
      waitingForTurn = false;
      calm = await pass(stop);
    });
  } catch (e) {
    if (mustJoin(e)) calm = joinAgain.value = true;
    else if (!(e instanceof Failed)) console.error(e);
  }
  if (!began) waitingForTurn = false;
  plan(calm);
}

/** The next try: soon while something waits or nobody answers, rarely when everything is sent or somebody has to join again first. */
function plan(calm: boolean): void {
  clearTimeout(timer);
  isCalm = calm && online.value;
  timer = setTimeout(() => (calm && document.hidden ? plan(calm) : void run()), isCalm ? waits.quiet : pause);
  if (!isCalm) pause = Math.min(pause * 2, waits.longest);
}

watch(session, now => { if (now === "ready") send(); }, { immediate: true });
watch(joinAgain, now => { if (!now) send(); }); // somebody has joined again, here or in another window
// When another call is lost, such as a look at the results, every screen says "No signal". The next pass finds out soon whether that is so.
// As long as it is the same trouble, the next call gets lost right after that pass, and the pause goes on growing. Otherwise it begins anew.
watch(online, () => {
  if (!isCalm) return;
  const now = performance.now();
  if (now - lostAt > 2 * pause) pause = waits.retry;
  lostAt = now;
  plan(true);
});
addEventListener("online", send);
document.addEventListener("visibilitychange", () => { if (!document.hidden) send(); });

/* ---------- one pass ---------- */

let download: Promise<void> | null = null; // of new forms, beside the sending: nothing that is saved has to wait for it

/** Compares, sends what the server lacks, and compares again, until there is nothing new to try. True when nothing is left to do. */
async function pass(stop: AbortSignal): Promise<boolean> {
  const tried = new Set<string>(); // everything gets one try in a pass
  try {
    await loadAgain(); // what other windows have saved
    for (;;) {
      const answer = await compare(), before = tried.size;
      if (answer && !isUpToDate(answer)) download ??= refresh().finally(() => { download = null; });
      for (let next = nextOf(answer, tried); next && !stop.aborted; next = nextOf(answer, tried)) {
        tried.add(next.key);
        busy.value = true;
        sending.value = next.id;
        await attempt(next).finally(() => { sending.value = null; });
      }
      if (stop.aborted) return false; // another window has taken over
      if (tried.size > before) continue;
      const { waiting } = countOf(entries.value, photosHere.value), isNew = () => !!nextOf(answer, tried);
      if (!answer || waiting || answer.lacks.versions.length) return false; // what did not work gets its next try soon
      await downloadOr(isNew);
      if (isNew()) continue;
      await tidy();
      return isUpToDate(answer);
    }
  } finally {
    busy.value = false;
  }
}

/** Waits for the new forms, but no longer than until something is saved, in this window or in another one. */
async function downloadOr(isNew: () => boolean): Promise<void> {
  let stop = () => {};
  await Promise.race([download, new Promise<void>(ok => { stop = watch(entries, () => { if (isNew()) ok(); }); })]);
  stop();
}

/** This phone has the newest forms and the newest schedule. */
const isUpToDate = (answer: HelloReply) => answer.tag === bundle.value?.tag;

interface Thing {
  id: string;
  key: string; // a report that was saved again meanwhile is a new thing
  send(): Promise<void>;
  refused?(): Promise<void>; // the server said no to the thing itself
}
const starts = new Map<string, number>(); // by id: how often it was started and did not arrive

/** In order: forms the server lost, reports, photos in the order of the questions. What did not arrive before goes last of its kind. */
function nextOf(answer: HelloReply | null, tried: Set<string>): Thing | undefined {
  const inVain = (a: Thing, b: Thing) => (starts.get(a.id) ?? 0) - (starts.get(b.id) ?? 0);
  const oldestFirst = entries.value.toReversed();
  const forms = (answer?.lacks.versions ?? []).map((id): Thing => ({ id, key: id, send: () => handBack(id) }));
  const reports = oldestFirst.filter(e => e.report && !isSent(e)).map(reportThing).sort(inVain);
  const photos = oldestFirst.flatMap(e => savedPhotos(e).filter(canGo).map(p => photoThing(e, p))).sort(inVain);
  return [...forms, ...reports, ...photos].find(thing => !tried.has(thing.key));
}
const reportThing = (e: Entry): Thing => ({ id: e.id, key: e.id + " " + e.report!.revision, send: () => sendReport(e) });
const photoThing = (e: Entry, p: Photo): Thing => ({ id: p.id, key: p.id, send: () => sendPhoto(e, p), refused: () => countRefusal(e, p) });

/** A photo that counts as lost gets one more try each time the app is opened, in case the fault was on the server. */
const canGo = (p: Photo) => !p.sent && photosHere.value.has(p.id) && (!isLost(p, photosHere.value) || !failures.value.has(p.id));

/** One thing that fails never stops the next one. Only a lost connection or a sign-in problem ends the pass. */
async function attempt(thing: Thing): Promise<void> {
  starts.set(thing.id, (starts.get(thing.id) ?? 0) + 1);
  try {
    await thing.send();
    starts.delete(thing.id);
    countFailure(thing.id, 0);
  } catch (e) {
    if (mustJoin(e)) throw e;
    if (!(e instanceof Failed)) console.error(e);
    else if (!e.ours) await compare(); // is it the connection, or only this one thing? Without a connection this ends the pass
    countFailure(thing.id, (failures.value.get(thing.id) ?? 0) + 1);
    if (e instanceof Failed && (e.status === 413 || (e.ours && [400, 415, 422].includes(e.status)))) await thing.refused?.();
  }
}

function countFailure(id: string, times: number): void {
  const next = new Map(failures.value);
  if (times) next.set(id, times); else next.delete(id);
  failures.value = next;
}

/* ---------- one thing ---------- */

const wrongReceipt = () => new Failed("The server confirmed something else.", 200, true);

/** A phone gives back a published form that the server lost with a restored backup. */
async function handBack(id: string): Promise<void> {
  const version = await read(d => d.get<Version>("versions", id));
  if (!version) return;
  const body: HandBack = { version };
  const { reply } = await call<VersionReceipt>("PUT", "/api/versions/" + id, body);
  if (reply.id !== id || reply.hash !== version.hash) throw wrongReceipt();
}

async function sendReport({ id, report, hash }: Entry): Promise<void> {
  const body: SendReport = { report: report!, hash, clock: new Date().toISOString() }, { revision } = body.report;
  const { reply, at } = await call<Receipt>("PUT", "/api/reports/" + id, body);
  // A newer copy has another hash, because the revision is part of what is hashed. Anything else is nonsense.
  const isNewer = reply.id === id && reply.revision > revision && reply.hash !== hash;
  if (isNewer) await note(id, e => ({ ...e, theirs: reply.revision }));
  if (reply.id !== id || reply.revision !== revision || reply.hash !== hash) throw wrongReceipt();
  // Only this revision counts as sent. What the scout has saved meanwhile still waits.
  await note(id, e => ({ ...e, sent: { ...proofFrom(at), revision, hash }, theirs: 0, aside: reply.aside ?? null }));
}

async function sendPhoto(e: Entry, photo: Photo): Promise<void> {
  const bytes = await read(d => d.get<ArrayBuffer>("photos", photo.id));
  if (!bytes) return rewrite(e.id, now => now); // looks again which photos are here, so this one shows as lost
  const headers = { [PHOTO_HEADERS.report]: e.id, [PHOTO_HEADERS.question]: photo.question, [PHOTO_HEADERS.sha256]: photo.sha256 };
  const { reply, at } = await call<PhotoReceipt>("PUT", "/api/photos/" + photo.id, bytes, { headers, patience: waits.photo });
  if (reply.id !== photo.id || reply.sha256 !== photo.sha256) throw wrongReceipt();
  await note(e.id, now => withPhoto(now, photo.id, p => ({ ...p, sent: proofFrom(at) })));
}

/** As long as the server does not have the report, its "no" may only mean that. */
async function countRefusal({ id }: Entry, photo: Photo): Promise<void> {
  await note(id, now => (isSent(now) ? withPhoto(now, photo.id, p => ({ ...p, refused: p.refused + 1 })) : now));
}

function withPhoto(e: Entry, id: string, work: (p: Photo) => Photo): Entry {
  return { ...e, photos: e.photos.map(p => (p.id === id ? work(p) : p)) };
}
