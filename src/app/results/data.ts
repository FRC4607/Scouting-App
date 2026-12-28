// What all phones have reported at this event. It is kept on this phone, so that result screens can be read without signal.
import { computed, ref, shallowRef, watch } from "vue";
import type { NewResults, Row } from "../../shared/api.ts";
import { coverageOf, type Coverage } from "../../shared/coverage.ts";
import { questionsIn, resultsFrom, type Results } from "../../shared/results.ts";
import type { EventAnalysis, PageDoc } from "../../shared/types.ts";
import { aboutOf } from "../common/lookup.ts";
import { sentenceOf } from "../common/said.ts";
import { call, online } from "../phone/api.ts";
import { bundle, isAdmin, matchForm, phoneTime } from "../phone/bundle.ts";
import { busy } from "../phone/sending.ts";
import { keepCopy, read } from "../phone/store.ts";
import { waits } from "../phone/waits.ts";

/** As it lies on this phone. Only the active event is kept. */
interface Kept extends NewResults {
  event: string;
  store: string; // of the server. After a restored backup the numbers of its reports begin again
  names: boolean; // asked as an admin, so the reports say who has scouted
  at: string | null; // when the server said so, by its own clock
  ahead: number; // ms that the clock of this phone was ahead of it
}
const kept = shallowRef<Kept | null>(null);
const rows = shallowRef<Row[]>([]); // apart from the rest, because everything is worked out anew whenever it changes

/** Also about what was asked at this event on forms that are off the phones by now. */
export const results = computed(() => {
  const { designs = [], away = [], event = null } = bundle.value ?? {}, used = new Set(rows.value.map(({ form }) => form));
  return resultsFrom(rows.value, questionsIn([...designs, ...away.filter(({ id }) => used.has(id))]), event);
});
const held = computed(() => kept.value?.held ?? []);
export const phones = computed(() => kept.value?.phones ?? []);
/** External TBA + Statbotics analysis inputs for the active event, cached offline alongside rows. */
export const analysis = computed<EventAnalysis | null>(() => kept.value?.analysis ?? null);
/** The time of the last answer. null: this phone has never got any results of this event. */
export const askedAt = computed(() => kept.value?.at ?? null);
export const trouble = ref(""); // why there is nothing newer

/* ---------- picked teams (alliance selection cross-off, persisted per event in IndexedDB) ---------- */

const pickedList = ref<string[]>([]);
export const pickedTeams = computed(() => new Set(pickedList.value));
let pickedFor = "";

function pickedKey(event = bundle.value?.event?.key): string {
  return "picked:" + (event ?? "none");
}

function loadPicked(): void {
  const event = bundle.value?.event?.key;
  if (!event || event === pickedFor) return;
  pickedFor = event;
  const key = pickedKey(event);
  void read(d => d.get<string[]>("kv", key)).then(saved => {
    if (bundle.value?.event?.key === event) pickedList.value = Array.isArray(saved) ? saved.filter(x => typeof x === "string") : [];
  }, () => {
    if (bundle.value?.event?.key === event) pickedList.value = [];
  });
}

export function togglePicked(team: string): void {
  const next = new Set(pickedList.value);
  if (next.has(team)) next.delete(team);
  else next.add(team);
  const arr = [...next];
  pickedList.value = arr;
  void keepCopy(d => d.put("kv", pickedKey(), arr));
}

export function clearPicked(): void {
  pickedList.value = [];
  void keepCopy(d => d.put("kv", pickedKey(), []));
}

/** Admin action: immediately refreshes TBA COPR/OPR/prior + Statbotics EPA on the server, then pulls results. */
export async function refreshAnalysisNow(): Promise<void> {
  await call("POST", "/api/admin/analysis", {}, { patience: 75_000 });
  await refreshResults();
}

/** In ms. The clock of a phone can be hours off, and it would say that old numbers are new. */
export const serverTime = computed(() => phoneTime.value - (kept.value?.ahead ?? 0));
/** When the server said what is shown here, in ms. */
export const asOf = computed(() => (askedAt.value ? Date.parse(askedAt.value) : serverTime.value));

/** Which robots of which matches have a report, and where the other reports are. null without an event. */
export function coverageFrom({ event, rows }: Results): Coverage | null {
  const { away = [], seats = {} } = bundle.value ?? {}, before = away.filter(form => aboutOf(form) === "robot").map(({ id }) => id);
  return event && coverageOf({
    event, rows, forms: [matchForm.value?.id ?? "", ...before], held: held.value, phones: phones.value, asOf: asOf.value,
    seats: isAdmin.value ? seats : {}, // only admins see who has it
  });
}

/** The result screens about one team, or those about all teams of the event, in their order. */
export const screensAbout = (about: PageDoc["about"]) => (bundle.value?.designs ?? [])
  .flatMap(({ slug, live: { doc } }) => (doc.kind === "page" && doc.about === about ? [{ slug, doc }] : []));
/** A team that was typed by hand can be called anything. */
export const addressOf = (slug: string, team = ""): string => "/results/" + slug + (team && "/" + encodeURIComponent(team));

/* ---------- getting it ---------- */

/** The rights of this device have ended. The numbers stay, also without signal, but not who has scouted and what lies on which phone. */
const withoutNames = (all: Kept): Kept => ({
  ...all, names: false, phones: [], rows: all.rows.map(row => ({ ...row, scout: "" })), held: all.held.map(one => ({ ...one, name: "" })),
});
/** What is here, as far as it belongs to the active event of this server. An admin gets it anew when it has no names. */
function fitting(all: Kept | null | undefined): Kept | null {
  if (!all || all.event !== bundle.value?.event?.key || all.store !== bundle.value.store) return null;
  return all.names === isAdmin.value ? all : all.names ? withoutNames(all) : null;
}
function show(next: Kept | null): void {
  if (next?.rows !== kept.value?.rows) rows.value = next?.rows ?? [];
  kept.value = next;
}

let opened: Promise<void> | null = null;
/** What this phone has from the last time. The first look at the server waits for it, and then asks only for what is new since. */
const open = (): Promise<void> => (opened ??= read(async d => {
  const event = bundle.value?.event?.key;
  const [found, picked] = await Promise.all([
    d.get<Kept>("kv", "results"),
    event ? d.get<string[]>("kv", pickedKey(event)) : Promise.resolve(undefined),
  ]);
  return { found, picked, event };
}).then(({ found, picked, event }) => {
  if (event && bundle.value?.event?.key === event) {
    pickedFor = event;
    if (Array.isArray(picked)) pickedList.value = picked.filter(x => typeof x === "string");
  }
  const good = fitting(found);
  if (good) {
    show(good);
    if (good !== found) void keepCopy(d => d.put("kv", "results", good));
  }
}, () => {}));

let work: Promise<void> | null = null;
let isWanted = false; // also while a look is under way, because its answer can lack what has come since
/** Gets what is new. Without signal the phone goes on with what it has. */
export function refreshResults(): Promise<void> {
  isWanted = true;
  return (work ??= look().finally(() => { work = null; }));
}
async function look(): Promise<void> {
  while (isWanted) {
    isWanted = false;
    await get().catch(e => { trouble.value = sentenceOf(e); });
  }
}
let storedAt = -Infinity; // when this phone has put the reports into its storage last, in ms since the app was opened

async function get(): Promise<void> {
  const { event, store } = bundle.value ?? {};
  if (!event || !store) return;
  await open();
  const nothing: Kept = { event: event.key, store, names: isAdmin.value, rows: [], upTo: 0, held: [], phones: [], at: null, ahead: 0 };
  const before = fitting(kept.value) ?? nothing;
  const path = "/api/results?event=" + encodeURIComponent(event.key) + "&after=" + before.upTo;
  const headers = before.analysis ? { "x-analysis-at": before.analysis.updatedAt } : undefined;
  const { reply, at } = await call<NewResults>("GET", path, undefined, { patience: waits.bundle, headers });
  if (fitting(before) !== before) return get(); // another event was chosen meanwhile, and these are the reports of the old one
  const ahead = at ? Date.now() - Date.parse(at) : before.ahead;
  const mergedAnalysis = reply.analysis ?? before.analysis;
  const next: Kept = {
    ...before, ...reply, ...(mergedAnalysis && { analysis: mergedAnalysis }), rows: merge(before.rows, reply.rows), at, ahead,
  };
  show(next);
  trouble.value = "";
  // Hundreds of reports are not stored again for a newer time alone, only now and then, so that it is nearly right without signal too.
  if (next.rows === before.rows && next.analysis === before.analysis && performance.now() - storedAt < waits.quiet) return;
  storedAt = performance.now();
  void keepCopy(d => d.put("kv", "results", next)); // a full phone goes on with what it has shown, and asks for it again the next time
}

/**
 * A report that has changed comes again. One that does not count any more comes once, so that every phone forgets it.
 * They stand in the order of the server, so that two phones never say the same thing in two ways.
 */
function merge(before: Row[], fresh: Row[]): Row[] {
  const all = new Map(before.map(row => [row.id, row]));
  if (!fresh.some(({ id, counted }) => counted || all.has(id))) return before; // nothing is worked out again
  for (const row of fresh) if (row.counted) all.set(row.id, row); else all.delete(row.id);
  return [...all.values()].sort((a, b) => a.number - b.number);
}

/* ---------- when ---------- */

watch(() => [bundle.value?.event?.key, bundle.value?.store, isAdmin.value].join(), () => {
  const good = fitting(kept.value);
  if (good !== kept.value) show(good);
  if (good) void keepCopy(d => d.put("kv", "results", good));
  else if (bundle.value && !isAdmin.value) void keepCopy(async d => {
    const stored = await d.get<Kept>("kv", "results");
    if (stored?.names) d.put("kv", "results", withoutNames(stored));
  });
  if (opened) loadPicked();
  void refreshResults();
}, { immediate: true });
// This phone has just sent something, or the signal is back.
watch([busy, online], ([isBusy, isOnline]) => { if (!isBusy && isOnline) void refreshResults(); });
watch(online, isBack => { if (isBack) trouble.value = ""; }); // the server is there, and the next look can take a while
addEventListener("online", () => void refreshResults());
document.addEventListener("visibilitychange", () => { // the phone comes out of a pocket, and its numbers may be from this morning
  if (!document.hidden) void refreshResults();
});
setInterval(() => { if (!document.hidden) void refreshResults(); }, waits.quiet);
