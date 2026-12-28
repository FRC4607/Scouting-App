// Keeps the app on this phone, so that it opens without signal.
// The server writes one line above this one: const BUILD = "...", FILES = [["/index.html", "sha256-..."], ...];
const CACHE = "app-" + BUILD;
const NAMES = new Set(FILES.map(([name]) => name));

/**
 * The browser compares every file with the hash from our server. If one is wrong, for example because a network filter
 * answered with a page of its own, none of them is stored, and what is already here stays as it is.
 */
async function store() {
  const cache = await caches.open(CACHE);
  try {
    await cache.addAll(FILES.map(([name, hash]) => new Request(name, { cache: "reload", integrity: hash })));
  } catch (e) {
    await caches.delete(CACHE);
    throw e;
  }
}
self.addEventListener("install", event => event.waitUntil(store()));

// A new version waits until somebody taps Update on the Scout screen.
self.addEventListener("message", event => {
  if (event.data === "update") self.skipWaiting();
});

// This version takes over. It also takes the page of the very first visit, because the next version only waits
// while a page belongs to this one.
self.addEventListener("activate", event => {
  event.waitUntil(cleanUp().then(() => self.clients.claim()));
});

/** The files of older versions can go. When a newer one is already loading, its files lie here too, so it cleans up when it takes over. */
async function cleanUp() {
  const others = (await caches.keys()).filter(name => name !== CACHE);
  if (self.registration.installing || self.registration.waiting) return;
  await Promise.all(others.map(name => caches.delete(name)));
}

self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  const name = event.request.method === "GET" && url.origin === location.origin && fileFor(url.pathname);
  if (name) event.respondWith(answer(event, name));
});

/** The same rule as on the server: a path without a file ending gets the page. Null leaves it to the network. */
function fileFor(path) {
  if (NAMES.has(path)) return path;
  const isPage = !/^\/(api|export|health)(\/|$)/.test(path) && !/\.\w+$/.test(path);
  return isPage ? "/index.html" : null;
}

/** Without it the page stays empty. It has another name after every change, and a newer server does not have the old one any more. */
const SCRIPT = [...NAMES].find(name => name.endsWith(".js"));
const find = name => caches.match(name, { cacheName: CACHE }).catch(() => undefined); // a storage that is broken has nothing
let repair = null; // store() at work

/**
 * Browsers can lose stored files. Then this one comes from the network, and all of them are stored once more.
 * A page without its script is as good as lost, so it comes from there too. Without its style it still works.
 */
async function answer(event, name) {
  const [hit, script] = await Promise.all([find(name), name !== "/index.html" || find(SCRIPT)]);
  if (hit && script) return hit;
  repair ??= store().then(tellPages, () => {}).finally(() => { repair = null; });
  event.waitUntil(repair);
  return fetch(event.request);
}

/** An open page says whether every file is here, so it has to look again. */
async function tellPages() {
  for (const page of await self.clients.matchAll()) page.postMessage("stored");
}
