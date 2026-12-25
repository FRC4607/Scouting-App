// What all phones have reported at this event. It is kept on this phone, so that result screens can be read without signal.
import { computed, ref, shallowRef, watch } from "vue";
import type { NewResults, Row } from "../../shared/api.ts";
import { coverageOf, type Coverage } from "../../shared/coverage.ts";
import { questionsIn, resultsFrom, type Results } from "../../shared/results.ts";
import type { PageDoc } from "../../shared/types.ts";
import { aboutOf } from "../common/lookup.ts";
import { sentenceOf } from "../common/said.ts";
import { call, online } from "../phone/api.ts";
import { bundle, matchForm } from "../phone/bundle.ts";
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
export const held = computed(() => kept.value?.held ?? []);
export const phones = computed(() => kept.value?.phones ?? []);
/** The time of the last answer. null: this phone has never got any results of this event. */
export const askedAt = computed(() => kept.value?.at ?? null);
export const trouble = ref(""); // why there is nothing newer

/** The time by the clock of the server, in ms. The clock of a phone can be hours off, and it would say that old numbers are new. */
export const now = ref(Date.now());
const tick = () => { now.value = Date.now() - (kept.value?.ahead ?? 0); };
setInterval(tick, 20_000);
/** When the server said what is shown here, in ms. */
export const asOf = computed(() => (askedAt.value ? Date.parse(askedAt.value) : now.value));

/**
 * Which robots of which matches have a report, and where the other reports are. Those of a match form that is off the phones by now count
 * all the same, or a whole day would be missing on the evening of the last match. null without an event.
 */
export function coverageFrom({ event, rows }: Results, held: NewResults["held"], phones: NewResults["phones"]): Coverage | null {
  const { away = [], seats, me } = bundle.value ?? {}, forms = [matchForm.value, ...away.filter(form => aboutOf(form) === "robot")];
  const isOne = ({ form: id }: { form: string }) => forms.some(form => form?.id === id), plan = me?.admin ? seats! : {}; // only admins see who has it
  return event && coverageOf({ event, rows: rows.filter(isOne), held: held.filter(isOne), phones, seats: plan, asOf: asOf.value });
}

/** The result screens about one team, or those about all teams of the event, in their order. */
export const screensAbout = (about: PageDoc["about"]) => (bundle.value?.designs ?? [])
  .flatMap(({ slug, live: { doc } }) => (doc.kind === "page" && doc.about === about ? [{ slug, doc }] : []));
/** A team that was typed by hand can be called anything. */
export const addressOf = (slug: string, team = ""): string => "/results/" + slug + (team && "/" + encodeURIComponent(team));

/* ---------- getting it ---------- */

/** What is here belongs to the active event of this server, and has the names if this is a device of an admin. */
function isStillGood({ event, store, names }: Kept): boolean {
  const { value } = bundle;
  return event === value?.event?.key && store === value.store && names === value.me.admin;
}
function show(next: Kept | null): void {
  if (next?.rows !== kept.value?.rows) rows.value = next?.rows ?? [];
  kept.value = next;
  tick();
}

let opened: Promise<void> | null = null;
/** What this phone has from the last time. The first look at the server waits for it, and then asks only for what is new since. */
const open = (): Promise<void> => (opened ??= read(d => d.get<Kept>("kv", "results"))
  .then(found => { if (found && isStillGood(found)) show(found); }, () => {}));

let work: Promise<void> | null = null;
/** Gets what is new. Without signal the phone goes on with what it has. */
export const refreshResults = (): Promise<void> =>
  (work ??= get().catch(e => { trouble.value = sentenceOf(e); }).finally(() => { work = null; }));

async function get(): Promise<void> {
  const { event, store, me } = bundle.value ?? {};
  if (!event || !store || !me) return;
  await open();
  const nothing: Kept = { event: event.key, store, names: me.admin, rows: [], upTo: 0, held: [], phones: [], at: null, ahead: 0 };
  const before = kept.value && isStillGood(kept.value) ? kept.value : nothing;
  const path = "/api/results?event=" + encodeURIComponent(event.key) + "&after=" + before.upTo;
  const { reply, at } = await call<NewResults>("GET", path, undefined, { patience: waits.bundle });
  if (!isStillGood(before)) return get(); // another event was chosen meanwhile, and these are the reports of the old one
  const ahead = at ? Date.now() - Date.parse(at) : before.ahead;
  const next: Kept = { ...before, ...reply, rows: merge(before.rows, reply.rows), at, ahead };
  show(next);
  trouble.value = "";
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

watch(() => [bundle.value?.event?.key, bundle.value?.store, bundle.value?.me.admin].join(), () => {
  if (kept.value && !isStillGood(kept.value)) show(null);
  void refreshResults();
}, { immediate: true });
// This phone has just sent something, or the signal is back.
watch([busy, online], ([isBusy, isOnline]) => { if (!isBusy && isOnline) void refreshResults(); });
addEventListener("online", () => void refreshResults());
document.addEventListener("visibilitychange", () => { // the phone comes out of a pocket, and its numbers may be from this morning
  if (document.hidden) return;
  tick();
  void refreshResults();
});
setInterval(() => { if (!document.hidden) void refreshResults(); }, waits.quiet);
