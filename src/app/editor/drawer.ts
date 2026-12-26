// Changes that the server has not confirmed lie on this device too, in case the page is closed before there is signal.
// Every open editor has a drawer of its own and a lock with the same name. The browser lets go of the lock when the window is gone,
// so the others see what was left behind. LeftBehind.vue sends that, or says on every screen that it is still here.
import { AT_ONCE, type Draft, type SendEdits } from "../../shared/api.ts";
import type { Sent } from "../../shared/draft.ts";
import { count, newId } from "../../shared/text.ts";
import { complain } from "../common/said.ts";
import { call, Failed } from "../phone/api.ts";
import { read, write } from "../phone/store.ts";

const DRAWER = "edits "; // followed by the short name of the form, and a name for the window

export interface Drawer {
  name: string;
  slug: string;
  design: string; // id of the form, because another one can have its short name later
  title: string;
  by: string; // who has made the changes, because the next one who has this device must not send them without knowing
  edits: Sent[];
}
/** All drawers of this window. The storage has the same for the case that the window is closed, but it does not always work. */
const here = new Map<string, Drawer>(), open = new Set<string>();

/** Stores these, and takes away those with these names. False when the storage does not work: then they are only in this window. */
function store(drawers: Drawer[], emptied: string[]): Promise<boolean> {
  for (const drawer of drawers) here.set(drawer.name, drawer);
  for (const name of emptied) here.delete(name);
  return write(d => {
    for (const drawer of drawers) d.put("kv", drawer.name, drawer);
    for (const name of emptied) d.remove("kv", name);
  }).then(() => true, () => false);
}
export const empty = (...names: string[]): Promise<boolean> => store([], names);

/** One for an editor, until closed resolves. Gives the function that stores all that waits now. emptied: drawers of which all is in it. */
export function openDrawer(slug: string, closed: Promise<void>) {
  const name = DRAWER + slug + " " + newId("w");
  open.add(name);
  void navigator.locks.request(name, () => closed);
  void closed.then(() => open.delete(name));
  return (content: Omit<Drawer, "name" | "slug">, emptied: string[] = []): Promise<boolean> =>
    (content.edits.length ? store([{ ...content, name, slug }], emptied) : empty(name, ...emptied));
}

/** The drawers of closed editors, from all windows. */
export async function leftBehind(): Promise<Drawer[]> {
  const { held = [] } = await navigator.locks.query(), known = new Set([...here.keys(), ...held.map(({ name }) => name)]);
  const stored = await read(async d => {
    const names = (await d.keys("kv")).filter(name => name.startsWith(DRAWER) && !known.has(name));
    return Promise.all(names.map(async name => (await d.get<Drawer>("kv", name))!));
  }).catch(() => []);
  return [...stored, ...here.values()].filter(({ name, by }) => by && !open.has(name)); // one without a name is from an app before this one
}

/** Our own server says that it has no such form or version. */
export const isGone = (e: unknown): boolean => e instanceof Failed && e.ours && e.status === 404;
/** For the person who has made them, once. */
export const tellGone = (title: string, { length }: Sent[]): void => complain(new Error(
  "Somebody has thrown " + title + " away, and with it " + count(length, "change that was", "changes that were")
  + " only on this device."));

/** Rejects with a sentence when it does not work, and then all of it stays. What the server has already counts once. */
export async function sendDrawer({ name, slug, design, title, edits }: Drawer): Promise<void> {
  try {
    for (let at = 0; at < edits.length; at += AT_ONCE) {
      const some: SendEdits = { edits: edits.slice(at, at + AT_ONCE), design };
      await call<Draft>("POST", "/api/admin/designs/" + slug + "/edits", some);
    }
  } catch (e) {
    if (!isGone(e)) throw e;
    tellGone(title, edits);
  }
  await empty(name);
}
