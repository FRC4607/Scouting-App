// Everything this phone keeps lies in IndexedDB. No other file touches it.
import { waits } from "./waits.ts";

const NAME = "scouting";
const VERSION = 1; // goes up when a drawer is added; drawers are never removed or renamed
const DRAWERS = ["kv", "reports", "photos", "versions"] as const;
type Drawer = (typeof DRAWERS)[number];
/** The key of a block that keeps room for reports. It is given up when something finds no other room, see hasRoomForPhotos(). */
const RESERVE = "reserve";

/** What a piece of work may do with the drawers. It must not wait for anything else, or the browser ends it halfway. */
export interface Desk {
  get<T>(drawer: Drawer, key: string): Promise<T | undefined>;
  all<T>(drawer: Drawer): Promise<T[]>;
  keys(drawer: Drawer): Promise<string[]>;
  put(drawer: Drawer, key: string, value: unknown): void;
  remove(drawer: Drawer, key: string): void;
}
type Work<T> = (desk: Desk) => Promise<T> | T;

export const read = <T>(work: Work<T>): Promise<T> => twice(work, "readonly", "relaxed");

/**
 * All of the work happens or none of it, and nobody gets in between. Resolves when the browser has confirmed it.
 * With "strict" that means it is on disk. Errors come with a sentence for the scout.
 */
export const write = <T>(work: Work<T>, durability: "relaxed" | "strict" = "relaxed"): Promise<T> =>
  inLine(() => twice(work, "readwrite", durability));

/**
 * For copies of what the server has, such as the reports of all other phones. When there is no room left for one, it is not stored, and the
 * room that is kept for reports stays as it is. Nobody is told, because the server has it and can send it again.
 */
export const keepCopy = (work: Work<unknown>): Promise<void> => inLine(() => once(work, "readwrite", "relaxed")).then(() => {}, () => {});

let line: Promise<unknown> = Promise.resolve();
let hungAt = -Infinity; // when the storage last gave no answer

/** One after the other. When a tap has to be stored a second time, it must not land on top of the next one. */
function inLine<T>(store: () => Promise<T>): Promise<T> {
  const asked = performance.now();
  const mine = line.then(() => {
    // Whoever waited behind a write that got no answer is told at once. Each would wait as long again, and the last one for minutes.
    if (asked < hungAt) throw new Error(NOT_STORED);
    return store();
  });
  line = mine.catch(e => { if (gotNoAnswer(e) || gotNoAnswer(e.cause)) hungAt = performance.now(); });
  return mine;
}

/* ---------- room on this phone ---------- */

// Photos must never take the room that reports need.
// Asking the browser is not enough: Chrome always says that 10 GB are free, and when photos have filled the phone, not even a report
// of 1 KB fits. So a block of 10 MB is stored before the first photo. When a write finds no room, twice() gives the block up.
// That is enough for a thousand reports, and from then on there are no more photos.
const FREE = 50_000_000;
const BLOCK = 10_000_000;

/** May a photo be stored? Lays down the reserve if it is missing. Rejects with a sentence when the storage does not work at all. */
export async function hasRoomForPhotos(): Promise<boolean> {
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
  if (quota !== undefined && usage !== undefined && quota - usage < FREE) return false;
  try {
    await write(async d => { if (!(await d.keys("kv")).includes(RESERVE)) d.put("kv", RESERVE, noise(BLOCK)); });
    return true;
  } catch (e) {
    if (isAboutSpace(e)) return false;
    throw e;
  }
}
const isAboutSpace = (e: unknown) => ((e as Error).cause as DOMException | undefined)?.name === "QuotaExceededError";

/** Random, because some browsers would press a block of zeros together until nothing is left of it. */
function noise(size: number): ArrayBuffer {
  const bytes = new Uint8Array(size), most = 65_536; // the browser fills no more than this at once
  for (let i = 0; i < size; i += most) crypto.getRandomValues(bytes.subarray(i, i + most));
  return bytes.buffer;
}

/** Asks the browser never to clear the storage by itself. It may say no without asking anybody. */
export async function askToStay(): Promise<void> {
  await navigator.storage?.persist?.();
}

/* ---------- how it works inside ---------- */

/** What fails is tried a second time, after what can be done about it. So work can run twice and must change nothing but the drawers. */
async function twice<T>(work: Work<T>, mode: IDBTransactionMode, durability: IDBTransactionDurability): Promise<T> {
  try {
    return await once(work, mode, durability);
  } catch (e) {
    if (!(e instanceof DOMException)) throw e; // a sentence of our own
    if (e.name === "QuotaExceededError") await once(d => d.remove("kv", RESERVE), "readwrite", "relaxed").catch(() => {});
    else disconnect(); // Safari sometimes drops the connection; it is opened again
  }
  try {
    return await once(work, mode, durability);
  } catch (e) {
    throw e instanceof DOMException ? new Error(inWords(e, mode), { cause: e }) : e;
  }
}

const NOT_STORED = "Not stored, because the storage of this phone did not work. Keep this page open and try again.";

function inWords(e: DOMException, mode: IDBTransactionMode): string {
  if (e.name === "QuotaExceededError") return "Not stored, because this phone is full. Delete something else on it, then try again.";
  return mode === "readonly" ? "The storage of this phone did not answer. Try again." : NOT_STORED;
}

async function once<T>(work: Work<T>, mode: IDBTransactionMode, durability: IDBTransactionDurability): Promise<T> {
  await notLeaving();
  const db = await connect();
  return new Promise<T>((ok, no) => {
    const t = db.transaction(DRAWERS, mode, { durability });
    let result: T, problem: unknown = null;
    const stop = (why: unknown) => {
      problem = why;
      abort(t);
    };
    // A browser whose storage hangs says nothing at all. The scout must not wait for that without a word.
    const clock = setTimeout(() => { stop(noAnswer()); no(problem); }, waits.storage);
    const over = () => { clearTimeout(clock); running.delete(t); };
    running.add(t);
    t.oncomplete = () => { over(); ok(result); };
    t.onabort = () => {
      over();
      // A failing put() aborts the transaction with QuotaExceededError while pending reads reject with AbortError; keep QuotaExceededError.
      const cause = t.error?.name === "QuotaExceededError" ? t.error : problem ?? t.error ?? new DOMException("Aborted", "AbortError");
      no(cause);
    };
    const run = async () => work(deskOf(t));
    run().then(r => {
      result = r;
      t.commit(); // at once, so that nothing is left open when this window is closed now
    }).catch(stop);
  });
}
const noAnswer = () => new DOMException("No answer", "TimeoutError");
const gotNoAnswer = (e: unknown) => e instanceof DOMException && e.name === "TimeoutError";

function abort(t: IDBTransaction): void {
  try { t.abort(); } catch { /* it is over already */ }
}

function deskOf(t: IDBTransaction): Desk {
  const answer = <T>(request: IDBRequest) => new Promise<T>((ok, no) => {
    request.onsuccess = () => ok(request.result as T);
    request.onerror = () => no(request.error);
  });
  return {
    get: (drawer, key) => answer(t.objectStore(drawer).get(key)),
    all: drawer => answer(t.objectStore(drawer).getAll()),
    keys: drawer => answer(t.objectStore(drawer).getAllKeys()),
    put: (drawer, key, value) => { t.objectStore(drawer).put(value, key); }, // when it fails, the whole work fails
    remove: (drawer, key) => { t.objectStore(drawer).delete(key); },
  };
}

let connection: Promise<IDBDatabase> | null = null;

function connect(): Promise<IDBDatabase> {
  connection ??= open(VERSION).catch(e => {
    // A newer app was here and this older one was put back. The newer one only added drawers, so everything still fits.
    if (e instanceof DOMException && e.name === "VersionError") return open();
    throw e;
  });
  connection.catch(() => { connection = null; });
  return connection;
}

function disconnect(): void {
  connection?.then(db => db.close(), () => {});
  connection = null;
}

function open(version?: number): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const request = indexedDB.open(NAME, version);
    const clock = setTimeout(() => {
      no(noAnswer());
      request.onsuccess = () => request.result.close(); // nobody uses it any more, and it would keep a newer app out
    }, waits.storage);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const drawer of DRAWERS) if (!db.objectStoreNames.contains(drawer)) db.createObjectStore(drawer);
    };
    request.onsuccess = () => {
      clearTimeout(clock);
      const db = request.result;
      db.onversionchange = disconnect; // a newer app in another window wants to add a drawer
      db.onclose = disconnect; // the browser closed it; the next piece of work opens it again
      ok(db);
    };
    request.onerror = () => no(request.error);
  });
}

/* ---------- leaving ---------- */

// A window that is closed in the middle of a write locks the storage for all others. Chrome opens it again only after half a minute.
// So a window that leaves lets go of everything and begins nothing new. What is cut off here was never confirmed to anybody.
const running = new Set<IDBTransaction>();
let leftAt = -Infinity;

function leave(): void {
  leftAt = performance.now();
  running.forEach(abort);
  disconnect();
}
addEventListener("pagehide", leave);
document.addEventListener("freeze", leave); // the phone puts a window in the background to sleep

/** The page can also come back, or stay after all. Then its work goes on a second later. */
async function notLeaving(): Promise<void> {
  while (performance.now() - leftAt < 1000) await new Promise(ok => setTimeout(ok, 100));
}
