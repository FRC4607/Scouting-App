// Joining, and everything a phone needs to work without signal: forms, look, event and schedule in one download.
import { computed, ref, shallowRef, watch } from "vue";
import type { Bundle, Join, Me, OpenInvite } from "../../shared/api.ts";
import { titleOf } from "../../shared/doc.ts";
import { isOver } from "../../shared/schedule.ts";
import { uuid } from "../../shared/text.ts";
import type { Version } from "../../shared/types.ts";
import { widgets } from "../../widgets/index.ts";
import { call, countJoin, mustJoin, online } from "./api.ts";
import { load, readSkipped } from "./entries.ts";
import { askToStay, hasRoomForPhotos, read, write } from "./store.ts";
import { appStored } from "./update.ts";
import { waits } from "./waits.ts";
import { onNews, tell } from "./windows.ts";
export { online };

export const bundle = shallowRef<Bundle | null>(null);
/** "ready" also without signal, once this phone has joined. The reports on this phone are read by then. */
export const session = ref<"loading" | "join" | "ready">("loading");
/** The server does not know this phone any more. Saving goes on, sending waits until somebody joins again. */
export const joinAgain = ref(false);
/** Titles of forms that use something this app cannot draw yet. The phone goes on with the last version it can draw. */
export const outdated = ref<string[]>([]);
/** The clock of this phone, in ms. It goes on for a screen that stays open all day, and for one that comes out of a pocket. */
export const phoneTime = ref(Date.now());
const tick = () => { phoneTime.value = Date.now(); };
setInterval(tick, 15_000);
document.addEventListener("visibilitychange", tick);
/**
 * Whether this device may do what admins do. Rights that were lent end by themselves, also without signal, and a device that the server does
 * not know any more has none. The server decides for itself: this is only about what stands on the screen.
 */
export const isAdmin = computed(() => {
  const { admin = false, adminUntil = null } = bundle.value?.me ?? {};
  const now = phoneTime.value - (stored?.ahead ?? 0);
  return admin && !joinAgain.value && (!adminUntil || Date.parse(adminUntil) > now);
});
/** The first form about one robot in a match. The Scout screen offers it for the next match. */
export const matchForm = computed(() => bundle.value?.designs.find(({ live: { doc } }) => doc.kind === "form" && doc.about === "robot"));

/* ---------- the forms ---------- */

/** What lies on disk: the download as it came, and the last version of every design that this app can draw. */
interface Stored {
  bundle: Bundle;
  drawable: Record<string, Version>; // by design
  name?: string; // of a scout who took over this phone, until the server has heard of it
  left?: string; // rights that were lent until then were given back here, perhaps before the server has heard of it
  since?: Record<string, number>; // by version: when it took the place of an older one here, in ms by the clock of this phone
  ahead?: number; // ms that the clock of this phone was ahead of the server
}
let stored: Stored | null = null;
let onDisk = false;

export const canDraw = (v: Version): boolean => v.needs.every(type => widgets.has(type));
const liveOf = (b: Bundle | null | undefined): Version[] => (b?.designs ?? []).map(d => d.live);
/** The last version of every design that this app can draw. */
const drawableOf = (...versions: Version[]) => Object.fromEntries(versions.filter(canDraw).map(v => [v.design, v]));
/** Ids of the versions that are in use now, also of those this app cannot draw. */
export const liveVersions = (): string[] => [...liveOf(stored?.bundle), ...liveOf(bundle.value)].map(v => v.id);
/** When this phone got a version, by its own clock. For what came with its first download that is when it was published. */
export const gotAt = ({ id, at }: Version): number => stored?.since?.[id] ?? Date.parse(at);

function show(next: Stored): void {
  stored = next;
  const { designs, me } = next.bundle;
  // A newer app that was taken back may have stored some that this one cannot draw, so all of them are looked at again.
  const usable = drawableOf(...Object.values(next.drawable), ...liveOf(next.bundle));
  outdated.value = designs.filter(d => !canDraw(d.live)).map(d => titleOf(d.live.doc));
  bundle.value = {
    ...next.bundle,
    designs: designs.filter(d => usable[d.id]).map(d => ({ ...d, live: usable[d.id]! })),
    me: { ...me, name: next.name ?? me.name },
  };
  session.value = "ready";
}

let asked = 0; // downloads that were started
let taken = 0; // number of the newest one that has arrived

/** Gets the newest forms and schedule. Without signal the phone goes on with what it has. */
export async function refresh(): Promise<void> {
  const mine = ++asked;
  try {
    // Kept only here. When Chrome keeps it too, it lets a second download wait 20 seconds for a first one that has no answer.
    const { reply, at } = await call<Bundle>("GET", "/api/bundle", undefined, { patience: waits.bundle, cache: "no-store" });
    // A later one was faster, or somebody has joined, or another window has stored one. Is a newer one here or on its way?
    if (mine < taken) return mine === asked ? refresh() : undefined;
    const isBundle = Array.isArray(reply.designs) && reply.tag && reply.me;
    if (!isBundle) return;
    taken = mine;
    await take(reply, at);
    if (isGivenBack(stored, reply.me)) await call("POST", "/api/leave", {});
  } catch (e) {
    if (mustJoin(e)) joinAgain.value = session.value === "ready";
  }
}

async function take(fresh: Bundle, at: string | null = null): Promise<void> {
  const ahead = at ? Date.now() - Date.parse(at) : undefined;
  const after = (now: Stored | null | undefined): Stored => {
    const before = liveOf(now?.bundle), news = liveOf(fresh).filter(v => before.some(old => old.design === v.design && old.id !== v.id));
    return {
      bundle: isGivenBack(now, fresh.me) ? withoutRights(fresh) : fresh,
      drawable: drawableOf(...Object.values(now?.drawable ?? {}), ...before, ...liveOf(fresh)),
      name: now?.name === fresh.me.name ? undefined : now?.name,
      left: now?.left,
      since: { ...now?.since, ...Object.fromEntries(news.map(({ id }) => [id, Date.now()])) },
      ahead: ahead ?? now?.ahead,
    };
  };
  let next: Stored;
  try {
    // Read and written in one step, as in change(): somebody may take over the phone at this very moment.
    next = await write(async d => {
      const [current, hasInstall] = await Promise.all([d.get<Stored>("kv", "bundle"), d.get("kv", "installation")]);
      const next = after(current);
      d.put("kv", "bundle", next);
      // Kept apart as well: a report needs its version for as long as it is here, and the server may ask for a lost one.
      for (const design of fresh.designs) d.put("versions", design.live.id, design.live);
      // A browser can clear the storage and keep the sign-in. The reports of this phone still belong to the installation the server knows.
      if (!hasInstall) d.put("kv", "installation", fresh.me.installation);
      return next;
    }, "strict");
    onDisk = true;
    tell({ bundle: true });
  } catch {
    onDisk = false; // A full phone. The new forms work until the app closes, and the Scout screen says that something is missing.
    next = after(stored);
  }
  show(next);
  joinAgain.value = false;
}

async function fromDisk(): Promise<void> {
  const found = await read(d => d.get<Stored>("kv", "bundle"));
  if (!found) return; // this phone has never joined
  onDisk = true;
  show(found);
}
onNews(news => {
  if (!("bundle" in news)) return;
  forgetAsked();
  // The other window has most likely talked to the server, so this one is signed in as well. If not, the next contact says so.
  fromDisk().then(() => { if (news.bundle !== "end") joinAgain.value = false; }, () => {});
});

/* ---------- joining ---------- */

/** Throws an Error with a sentence. sameName says that this scout knows of the other phone with this name. */
export async function join(code: string, name: string, sameName = false): Promise<void> {
  const body: Join = { code: code.trim(), name: firstName(name), installation: await installation(), sameName };
  await enter("/api/join", body);
}
/** A personal link for admins. The same rules. */
export async function openInvite(invite: string, name: string, sameName = false): Promise<void> {
  const body: OpenInvite = { invite, name: firstName(name), installation: await installation(), sameName };
  await enter("/api/admin/open", body);
}

export function firstName(name: string): string {
  if (!name.trim()) throw new Error("Type your first name.");
  return name.trim();
}

let entering: Promise<unknown> = Promise.resolve();
/** A hello waits until somebody who is joining has joined. It would carry the old name with the new sign-in, and the server would take that name. */
export const hasEntered = (): Promise<unknown> => entering;

async function enter(path: string, body: Join | OpenInvite): Promise<void> {
  const signedIn = signIn(path, body);
  entering = signedIn.catch(() => {});
  await signedIn;
  void askToStay();
  await refresh();
  if (!bundle.value) throw new Error("You are in, but the forms did not come through. Check the signal and try again.");
}

async function signIn(path: string, body: Join | OpenInvite): Promise<void> {
  const { reply: me, at } = await call<Me>("POST", path, body), ahead = at ? Date.now() - Date.parse(at) : undefined;
  forgetAsked();
  // It counts at once, also on a full phone, and also when the download after it does not come.
  const work = (now: Stored): Stored => ({ ...now, name: me.name, ahead: ahead ?? now.ahead, bundle: { ...now.bundle, me } });
  if (stored) await change(work).catch(() => show(work(stored!)));
  joinAgain.value = false;
}
/** Somebody has joined, or another window has stored a download. What was asked before that can still be answered, and it knows less. */
function forgetAsked(): void {
  countJoin();
  taken = asked + 1;
}

/** Another scout takes over this phone. */
export async function rename(typed: string): Promise<void> {
  const name = firstName(typed);
  await change(now => ({ ...now, name }));
}
/** What changes here needs no signal: the server hears of it at the next contact. */
async function change(work: (now: Stored) => Stored, signal: true | "end" = true): Promise<void> {
  const next = await write(async d => {
    const next = work((onDisk ? await d.get<Stored>("kv", "bundle") : null) ?? stored!);
    d.put("kv", "bundle", next);
    return next;
  }, "strict");
  show(next);
  tell({ bundle: signal });
}

/** Made once on this phone. Only the installation that made a report may replace it. */
async function installation(): Promise<string> {
  if (!isSecureContext) throw new Error("The app cannot work at this address. Open the one that starts with https.");
  try {
    return await write(async d => {
      const id = (await d.get<string>("kv", "installation")) ?? uuid();
      d.put("kv", "installation", id);
      return id;
    }, "strict");
  } catch (e) {
    const why = "This browser does not let the app store anything. Do not use a private window, and check that the phone is not full.";
    throw new Error(why, { cause: e });
  }
}

/* ---------- the rights of an admin ---------- */

/** The server has not heard yet that the rights it speaks of were given back here. */
const isGivenBack = (now: Stored | null | undefined, { adminUntil }: Me): boolean => !!adminUntil && adminUntil === now?.left;
/** As long as the tag is empty, the next contact brings everything anew. */
const withoutRights = (b: Bundle): Bundle => ({ ...b, tag: "", me: { ...b.me, admin: false, adminUntil: null } });

/** They end here at once, also without signal and on a full phone. */
async function endRights(left = stored?.left): Promise<void> {
  const work = (now: Stored): Stored => ({ ...now, left, bundle: withoutRights(now.bundle) });
  await change(work, "end").catch(() => show(work(stored!)));
}
/** Somebody is done with a tablet that was lent the rights for a while. */
export async function giveBack(): Promise<void> {
  await endRights(bundle.value?.me.adminUntil ?? undefined);
  void refresh();
}
watch(joinAgain, now => { if (now && bundle.value?.me.admin) void endRights(); }); // an admin has removed this device

/* ---------- ready for no signal ---------- */

interface Ready {
  app: boolean; // every file of the app is on this phone
  forms: boolean; // the forms are too, and this app can draw the newest ones
  schedule: boolean;
  installed: boolean; // on the home screen
  space: boolean; // room for photos
}
export const ready = ref<Ready>({ app: false, forms: false, schedule: false, installed: false, space: false });

const standalone = matchMedia("(display-mode: standalone)");
/** iPhones have a way of their own to say it. */
const isInstalled = () => standalone.matches || (navigator as { standalone?: boolean }).standalone === true;

async function checkReady(): Promise<void> {
  const b = onDisk ? bundle.value : null;
  ready.value = {
    ...ready.value,
    app: appStored.value,
    forms: !!b?.designs.some(d => d.kind === "form") && !outdated.value.length,
    schedule: !!b?.event?.matches.length && !isOver(b.event, Date.now()),
    installed: isInstalled(),
  };
  const space = onDisk && (await hasRoomForPhotos().catch(() => false)); // this one takes longer, because it lays down the reserve
  ready.value = { ...ready.value, space };
}

/* ---------- start ---------- */

const pause = (ms: number) => new Promise(ok => setTimeout(ok, ms));

async function start(): Promise<void> {
  watch([bundle, appStored], checkReady, { immediate: true });
  standalone.addEventListener("change", checkReady);
  document.addEventListener("visibilitychange", checkReady);
  if (isInstalled()) void askToStay(); // browsers say yes more often once the app is on the home screen
  await Promise.race([readPhone(), pause(waits.opening)]);
  if (session.value === "ready") return;
  // Nothing here. Either this phone never joined, or its storage was cleared while the sign-in is still good.
  await Promise.race([refresh(), pause(waits.retry)]);
  if (session.value === "loading") session.value = "join";
}
void start();

/**
 * Reads what is on this phone, and tries again for as long as the storage does not open: after the browser was killed, it stays locked
 * until the old process is really gone. Ten seconds have been seen. A phone that has joined must not be asked to join again in that time,
 * as if all of its reports were lost. Should it take longer than somebody waits, the phone is ready as soon as the storage opens.
 */
async function readPhone(): Promise<void> {
  for (;;) {
    try {
      await load();
      await readSkipped();
      return await fromDisk();
    } catch (e) {
      const { cause } = e as Error;
      if (cause instanceof DOMException && cause.name === "SecurityError") return; // this browser never lets the app store anything
      console.warn("The storage does not open yet.", cause ?? e);
      await pause(waits.retry / 3);
    }
  }
}
