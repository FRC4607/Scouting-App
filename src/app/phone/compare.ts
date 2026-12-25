// Compares what this phone holds with what the server has. One rule covers a lost reply, a lost photo file and a restored backup.
// It also decides when this phone may forget its copies.
import { shallowRef } from "vue";
import type { Hello, HelloReply } from "../../shared/api.ts";
import { widgets } from "../../widgets/index.ts";
import { call, Failed, mustJoin } from "./api.ts";
import { bundle, joinAgain, liveVersions } from "./bundle.ts";
import { entries, note, photosHere, rewrite, type Entry, type Proof } from "./entries.ts";
import { afterHello, countOf, heldOf, heldPhotos, marksOf, mayGo } from "./states.ts";
import { read, write } from "./store.ts";
import { build } from "./update.ts";
import { onNews, tell } from "./windows.ts";

/** Marks of everything the server had when it last compared the whole list and lacked nothing. */
const agreed = shallowRef<ReadonlySet<string> | null>(null);
onNews(news => { if ("agreed" in news) agreed.value = news.agreed && new Set(news.agreed); });

/** The server agreed to the whole list, and nothing was saved since. */
export function allAgreed(): boolean {
  const reports = entries.value.flatMap(e => heldOf(e) ?? []), photos = entries.value.flatMap(heldPhotos);
  return agreed.value !== null && marksOf(reports, photos).every(mark => agreed.value!.has(mark));
}

let server: Proof = { store: "", at: null }; // which server it was at the last hello, and its clock
/** For something the server has just confirmed. */
export const proofFrom = (at: string | null): Proof => ({ store: server.store, at });

/** Says hello with the whole list. Gives the answer, or null when the server cannot compare now. Throws without a connection. */
export async function compare(): Promise<HelloReply | null> {
  const held = entries.value.filter(e => e.report), reports = held.map(e => heldOf(e)!), photos = held.flatMap(heldPhotos);
  const versions = await read(d => d.keys("versions")), store = server.store || (bundle.value?.store ?? null);
  const { unfinished } = countOf(entries.value, photosHere.value), { name } = bundle.value!.me;
  const came = await hello({ app: build, name, store, draws: [...widgets.keys()], versions, reports, photos, unfinished });
  if (!came) return null;
  const { lacks } = came.reply;

  joinAgain.value = false;
  server = { store: came.reply.store, at: came.at };
  const asked = new Set(photos.map(p => p.id)), after = (e: Entry) => afterHello(e, asked, lacks, server);
  for (const e of held) if (after(e) !== e) await note(e.id, after);

  const nothing = lacks.reports.length + lacks.photos.length + lacks.versions.length === 0;
  const marks = nothing ? marksOf(reports, photos) : null;
  agreed.value = marks && new Set(marks);
  tell({ agreed: marks });
  return came.reply;
}

async function hello(body: Hello): Promise<{ reply: HelloReply; at: string | null } | null> {
  try {
    const came = await call<HelloReply>("POST", "/api/hello", body), { store, lacks } = came.reply;
    const isComplete = store && [lacks?.reports, lacks?.photos, lacks?.versions].every(Array.isArray);
    if (!isComplete) throw new Failed("This is not our server.", 200, false);
    return came;
  } catch (e) {
    if (e instanceof Failed && e.ours && !mustJoin(e)) return null; // it cannot compare, but it may well take a report
    throw e;
  }
}

/** Forgets reports of events that are over and covered by a backup, and then the forms nobody needs any more. */
export async function tidy(): Promise<void> {
  const { store = "", backedUpAt = null, event } = bundle.value ?? {};
  const known = { store, backedUpAt, now: server.at, event: event?.key ?? null };
  const old = entries.value.filter(e => mayGo(e, known));
  if (!old.length || !allAgreed()) return;
  for (const { id } of old) await rewrite(id, e => (e && mayGo(e, known) ? null : e));
  await write(async d => {
    const used = new Set(liveVersions());
    for (const e of await d.all<Entry>("reports")) for (const report of [e.report, e.draft]) if (report) used.add(report.version);
    for (const id of await d.keys("versions")) if (!used.has(id)) d.remove("versions", id);
  });
}
