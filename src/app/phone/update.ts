// New versions of the app download quietly and wait. Only a tap on the Scout screen starts one, so an open form is never reloaded.
import { ref } from "vue";
import { path } from "../route.ts";
import { waits } from "./waits.ts";

/** The server writes it into the page. It is "dev" while somebody works on the app. */
export const build = document.querySelector<HTMLMetaElement>('meta[name="build"]')?.content ?? "dev";
export const updateReady = ref(false);
/** From the tap on Update until the new version is here. */
export const updating = ref(false);
/** Every file of the app is on this phone, so it opens without signal. */
export const appStored = ref(false);

const worker = import.meta.env.DEV ? undefined : navigator.serviceWorker; // while developing there are no files to store
let registration: ServiceWorkerRegistration | undefined;

/** When Chrome is asked right after a page has opened, it can take half a minute and more instead of a second. */
const calm = new Promise<void>(done => {
  const wait = () => setTimeout(done, waits.calm);
  if (document.readyState === "complete") wait();
  else addEventListener("load", wait, { once: true });
});

/** On the Scout screen only. The page is loaded again as soon as the new version has taken over. */
export async function updateNow(): Promise<void> {
  if (updating.value) return;
  updating.value = true;
  await calm;
  const waiting = registration?.waiting;
  if (!waiting) return reload(); // another window was faster
  // It can also be gone, when a still newer one has taken its place. That one is offered after the page has opened again.
  waiting.addEventListener("statechange", () => { if (updating.value && /activated|redundant/.test(waiting.state)) reload(); });
  waiting.postMessage("update"); // see public/sw.js
}
/** Not when the scout has gone on to a form meanwhile. The Scout screen then offers the new version again, and it is there at once. */
function reload(): void {
  updating.value = false;
  if (path.value === "/") location.reload();
}

async function look(): Promise<void> {
  const active = !!registration?.active, keys = active ? await caches.keys() : [];
  // When another window has switched to a newer version, its cache is here and the one of this window is gone.
  // If the browser evicted all caches instead, no newer version is waiting to replace it.
  const own = "app-" + build, hasOwn = keys.includes(own);
  const replaced = active && !hasOwn && keys.some(name => name.startsWith("app-"));
  updateReady.value = replaced || (active && !!registration?.waiting); // the very first version waits for a moment, too
  // Without this script the page stays empty, and a browser can lose it alone.
  const needed = ["/index.html", ...(replaced ? [] : [import.meta.url])];
  const where = replaced ? undefined : { cacheName: own };
  appStored.value = active && (await Promise.all(needed.map(name => caches.match(name, where)))).every(Boolean);
}
const follow = (one: ServiceWorker | null): void => one?.addEventListener("statechange", look);

/**
 * Runs at the start and whenever the app comes to the front, because the first try may have been without signal.
 * And it runs every few minutes, because a tablet on a table can show the app all day long.
 */
async function check(): Promise<void> {
  if (!worker || document.hidden) return;
  try {
    // While a new version is loading, the browser answers register() only when that is over, on a slow line after minutes.
    const now = (await worker.getRegistration()) ?? (await worker.register("/sw.js", { updateViaCache: "none" }));
    if (now !== registration) {
      registration = now;
      now.addEventListener("updatefound", () => follow(now.installing));
      follow(now.installing);
      follow(now.waiting);
    }
    await look();
    await now.update();
  } catch {
    // No signal, or a file was not the one our server built. What is here keeps working.
  }
}
document.addEventListener("visibilitychange", check);
addEventListener("online", check);
setInterval(check, waits.quiet);
worker?.addEventListener("message", look); // files that the browser had lost are here again, see public/sw.js
void check();
