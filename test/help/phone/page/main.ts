// The page for the tests of the phone. It holds the real modules, and hands that do what a screen would do.
// Only under /print the real screens come as well.
import "./hurry.ts"; // first, before anything starts
import { rest } from "../../../../src/app/common/rest.ts";
import * as bundle from "../../../../src/app/phone/bundle.ts";
import * as entries from "../../../../src/app/phone/entries.ts";
import * as photos from "../../../../src/app/phone/photos.ts";
import * as queue from "../../../../src/app/phone/queue.ts";
import * as route from "../../../../src/app/route.ts";
import * as store from "../../../../src/app/phone/store.ts";
import * as update from "../../../../src/app/phone/update.ts";
import { waits } from "../../../../src/app/phone/waits.ts";
import { sha256 } from "../../../../src/shared/text.ts";
import type { Answer, Report } from "../../../../src/shared/types.ts";
import { widgets } from "../../../../src/widgets/index.ts";
import { defineWidget, type Widget } from "../../../../src/widgets/widget.ts";
import { watchEffect } from "vue";

/** A screen has its own copy of the draft it shows. */
interface Copy {
  draft: Report;
  page: number;
  taps: [question: string, before: Answer][];
}
const copies = new Map<string, Copy>();

/** What matters about one report: the answers of its draft and of the last save. */
export interface State {
  id: string;
  draft: Report["answers"] | null;
  saved: Report["answers"] | null;
  revision: number; // of the last save, 0 before the first
}

const hands = {
  copies,
  /** The Scout screen: starts a form and opens it. */
  async start(slug: string, place: Partial<queue.Place>): Promise<string> {
    const form = bundle.bundle.value!.designs.find(d => d.slug === slug)!;
    const id = await queue.begin(form, { match: null, team: null, seat: null, ...place });
    await hands.open(id);
    return id;
  },
  /** The form screen: gets the form, and then its own copy of the stored draft. */
  async open(id: string): Promise<Copy> {
    await queue.versionOf(id);
    const { draft, page, taps } = structuredClone(hands.look(id));
    const copy = { draft: draft!, page, taps };
    copies.set(id, copy);
    return copy;
  },
  look: (id: string): queue.Kept => queue.kept.value.find(k => k.id === id)!,
  keep: (id: string): Promise<void> => queue.keepDraft({ id, ...copies.get(id)! }),
  /** An answer, written into the copy and then stored. */
  tap(id: string, question: string, value: Answer): Promise<void> {
    const copy = copies.get(id)!;
    copy.taps.push([question, copy.draft.answers[question] ?? null]);
    copy.draft.answers[question] = value;
    copy.draft.untapped = copy.draft.untapped.filter(q => q !== question);
    return hands.keep(id);
  },
  turn(id: string, page: number): Promise<void> {
    copies.get(id)!.page = page;
    return hands.keep(id);
  },
  /** The photo widget: stores a picture and then adds it to the answer. */
  async photo(id: string, question: string, file: Blob): Promise<string> {
    const photo = await photos.keepPhoto(file, { report: id, question });
    await photos.picture(photo);
    await hands.tap(id, question, [...((copies.get(id)!.draft.answers[question] ?? []) as string[]), photo]);
    return photo;
  },
  save: (id: string): Promise<void> => queue.saveReport(id, copies.get(id)!.draft),
  async change(id: string): Promise<void> {
    await queue.change(id);
    await hands.open(id);
  },

  states: (): State[] => queue.kept.value.map(({ id, draft, report }) => {
    return { id, draft: draft?.answers ?? null, saved: report?.answers ?? null, revision: report?.revision ?? 0 };
  }),
  /** Read from the disk again, not from memory. */
  async stored(id: string): Promise<State> {
    await entries.loadAgain();
    return hands.states().find(state => state.id === id) ?? { id, draft: null, saved: null, revision: 0 };
  },
  /** The hash of every picture that lies on this phone, by id. */
  async photoHashes(): Promise<Record<string, string>> {
    const ids = await store.read(d => d.keys("photos"));
    const bytes = await store.read(d => Promise.all(ids.map(id => d.get<ArrayBuffer>("photos", id))));
    return Object.fromEntries(await Promise.all(ids.map(async (id, n) => [id, await sha256(bytes[n]!)] as const)));
  },
  /** Resolves when no more than this many windows are left. A window that is closed can still finish what it has begun. */
  async windowsLeft(most: number): Promise<void> {
    for (let left = Infinity; left > most; await new Promise(ok => setTimeout(ok, 5)))
      left = (await navigator.locks.query()).held!.filter(lock => lock.name === "window").length;
  },
  /** Says in the console whatever the app shows as sent, at the very moment it does: "id revision" for a report, the id for a photo. */
  claim(): void {
    void navigator.locks.request("window", { mode: "shared" }, () => new Promise(() => {})); // for windowsLeft
    const claimed = new Set<string>();
    watchEffect(() => {
      const all = queue.chip.value.text === "All sent", now: string[] = [];
      for (const { id, report, state, photos } of queue.kept.value) {
        const inReport = Object.values(report?.answers ?? {}).flat();
        if (report && (all || state === "sent")) now.push(id + " " + report.revision);
        for (const p of photos) if (p.state === "sent" || (all && inReport.includes(p.id))) now.push(p.id);
      }
      const fresh = now.filter(claim => !claimed.has(claim));
      for (const claim of fresh) claimed.add(claim);
      if (fresh.length) console.log(["claims", ...fresh].join("|"));
    }, { flush: "sync" });
  },

  /** From now on the storage answers nothing at all, not even with an error, and the app soon gives up. Gives a function that ends it. */
  hangStorage(): () => void {
    const real = IDBDatabase.prototype.transaction, patience = waits.storage;
    const silent: unknown = new Proxy(() => {}, {
      get: (_, name) => (name === "then" ? undefined : silent),
      apply: () => silent,
      set: () => true,
    });
    IDBDatabase.prototype.transaction = () => silent as IDBTransaction;
    waits.storage = 200; // only now, because a busy computer can need longer for a storage that is well
    return () => {
      IDBDatabase.prototype.transaction = real;
      waits.storage = patience;
    };
  },
  /** Fills the storage until not even 1 KB fits. Chrome can find a little more a moment later. */
  async fill(): Promise<void> {
    const put = (size: number) => {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 65_536) crypto.getRandomValues(bytes.subarray(i, i + 65_536));
      return store.write(d => d.put("kv", "fill " + crypto.randomUUID(), bytes)).then(() => true, () => false);
    };
    for (const size of [1_000_000, 100_000, 10_000, 1000]) while (await put(size)) continue;
  },

  /** A drawn picture as a JPEG. Different seeds give different pictures. */
  async drawing(width = 80, height = 60, seed = 1): Promise<Blob> {
    const canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!;
    canvas.width = width;
    canvas.height = height;
    pen.fillStyle = "hsl(" + (seed * 47) % 360 + " 60% 50%)";
    pen.fillRect(0, 0, width, height);
    pen.fillStyle = "#fff";
    pen.fillRect(0, 0, width / 4, height / 4); // the upper left corner is white
    pen.fillStyle = "#000";
    pen.fillText(String(seed), width / 2, height / 2);
    return new Promise((ok, no) => canvas.toBlob(b => (b ? ok(b) : no(new Error("no picture"))), "image/jpeg", 0.9));
  },
  /** Resolves when the test is true, and rejects after a while. The app alone gives a storage that hangs 10 seconds before it tries again. */
  async until(test: () => boolean, patience = 60_000): Promise<void> {
    for (const end = performance.now() + patience; !test(); await new Promise(ok => setTimeout(ok, 5)))
      if (performance.now() > end) throw new Error("Never came true: " + test + " " + JSON.stringify(queue.chip.value));
  },
};

const phone = { ...bundle, ...queue, ...photos, ...route, ...update, rest, waits, store, entries, hands };
declare global {
  interface Window {
    phone: typeof phone;
  }
}
window.phone = phone;

if (location.pathname.startsWith("/print/")) {
  // Made up, as if somebody had just added a widget and not thought of paper.
  const stopwatch = defineWidget({
    type: "stopwatch", name: "Stopwatch", hint: "Seconds", icon: "clock", kind: "number", on: ["form"], minWidth: 156, settings: [], sample: () => 12,
  });
  (widgets as Map<string, Widget>).set(stopwatch.type, stopwatch as unknown as Widget);
  await import("../../../../src/app/main.ts");
}
