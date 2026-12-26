// What the server knows about the setup. Setup and the editor read it here, and the answer to every change brings the new state along.
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import type { Status } from "../../shared/api.ts";
import { call } from "../phone/api.ts";
import { bundle, refresh } from "../phone/bundle.ts";

export const status = shallowRef<Status | null>(null);
/** The time of the server at its last answer. The clock of this laptop may be wrong. */
export const now = ref(Date.now());
/** Why there is nothing newer, in a sentence. Empty while all is well. */
export const trouble = ref("");
/** Whoever has only borrowed the rights of an admin for a while cannot make other admins, take away their rights or make links. */
export const isForGood = computed(() => !bundle.value?.me.adminUntil);

const EVERY = 30_000; // ms between two looks at the server; longer than the app waits for an answer
let turn = 0; // so that a late answer never puts an older state over a newer one

export async function load(): Promise<void> {
  const mine = ++turn;
  try {
    const { reply, at } = await call<Status>("GET", "/api/admin/status");
    if (mine === turn) take(reply, at);
  } catch (e) {
    if (mine === turn) trouble.value = (e as Error).message;
  }
}

function take(fresh: Status, at: string | null): void {
  turn++;
  // A new form can be without a title for a while. Every screen calls it the same then.
  status.value = { ...fresh, designs: fresh.designs.map(design => ({ ...design, title: design.title || "No title yet" })) };
  now.value = at ? Date.parse(at) : Date.now();
  trouble.value = "";
}

/** For every address that changes the setup. Throws an Error with a sentence. */
export async function change(method: string, path: string, body?: object, patience?: number): Promise<Status> {
  try {
    const { reply, at } = await call<Status>(method, path, body, { patience });
    take(reply, at);
    void refresh(); // this device is a phone like all others and wants the new forms and the new event, too
    return reply;
  } catch (e) {
    void load(); // it may have been done all the same, when only the answer got lost
    throw e;
  }
}

/** Keeps the state fresh while the screen is open and somebody can see it. */
export function keepFresh(): void {
  const look = () => { if (!document.hidden) void load(); };
  let timer: ReturnType<typeof setInterval>;
  onMounted(() => {
    look();
    timer = setInterval(look, EVERY);
    document.addEventListener("visibilitychange", look);
    addEventListener("online", look);
  });
  onUnmounted(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", look);
    removeEventListener("online", look);
  });
}
