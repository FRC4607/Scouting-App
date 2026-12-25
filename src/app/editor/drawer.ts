// Changes that the server has not confirmed lie on this device too, in case the page is closed before there is signal.
// Every open editor has a drawer of its own and a lock with the same name. The browser lets go of the lock when the window is gone,
// so the others see what was left behind.
import type { Draft, SendEdits } from "../../shared/api.ts";
import type { Sent } from "../../shared/draft.ts";
import { newId } from "../../shared/text.ts";
import { call } from "../phone/api.ts";
import { read, write } from "../phone/store.ts";

const DRAWER = "edits "; // followed by the short name of the form, and a name for the window

/**
 * One for an editor, until closed resolves. Gives the function that stores everything that waits now. emptied: drawers of which all is in it.
 * When the storage does not work, nobody has to know, because the changes are sent all the same.
 */
export function openDrawer(slug: string, closed: Promise<void>): (waiting: Sent[], emptied?: string[]) => void {
  const mine = DRAWER + slug + " " + newId("w");
  void navigator.locks.request(mine, () => closed);
  return (waiting, emptied = []) => void write(d => {
    if (waiting.length) d.put("kv", mine, waiting);
    else d.remove("kv", mine);
    for (const name of emptied) d.remove("kv", name);
  }).catch(() => {});
}

/** The drawers of closed editors, those of one form or of all. */
export async function leftBehind(slug = ""): Promise<{ name: string; edits: Sent[] }[]> {
  const { held = [] } = await navigator.locks.query(), open = new Set(held.map(({ name }) => name));
  return read(async d => {
    const names = (await d.keys("kv")).filter(name => name.startsWith(DRAWER + (slug && slug + " ")) && !open.has(name));
    return Promise.all(names.map(async name => ({ name, edits: (await d.get<Sent[]>("kv", name)) ?? [] })));
  });
}

/** Sends all of it, so that nobody has to open the forms again. Setup calls it. Tells if there was anything. */
export async function sendLeftovers(): Promise<boolean> {
  const left = await leftBehind();
  const sent = await Promise.allSettled(left.map(async ({ name, edits }) => { // one that does not work must not hold back the others
    await call<Draft>("POST", "/api/admin/designs/" + name.split(" ")[1] + "/edits", { edits } satisfies SendEdits);
    await write(d => d.remove("kv", name));
  }));
  return sent.some(({ status }) => status === "fulfilled");
}
