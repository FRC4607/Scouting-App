// The draft behind an open editor. So a test can change anything, whatever the panel looks like, and see what is stored of it.
import assert from "node:assert/strict";
import type { JSHandle, Page } from "playwright-core";
import type { OpenDraft } from "../../../src/app/editor/draft.ts";
import type { Drawer } from "../../../src/app/editor/drawer.ts";
import { designFile } from "../../../src/server/db/designs.ts";
import { replay, type Edit, type Sent } from "../../../src/shared/draft.ts";
import type { Doc } from "../../../src/shared/types.ts";
import { faultsOn, type Fault } from "../measure.ts";
import type { Stage } from "./stage.ts";

export type Draft = JSHandle<OpenDraft>;

/** Editor.vue hands it to all of its parts. Only a build for development, as setup() makes one, lets a test look there. */
export async function draftOn(page: Page): Promise<Draft> {
  await page.locator("main").waitFor();
  return page.evaluateHandle(() => {
    interface Part { parent: Part | null; provides: Record<symbol, { draft: OpenDraft }> }
    let part = (document.querySelector("main") as unknown as { __vueParentComponent: Part | null }).__vueParentComponent;
    for (; part; part = part.parent)
      for (const key of Object.getOwnPropertySymbols(part.provides)) if (key.description === "editing") return part.provides[key]!.draft;
    throw new Error("No editor is open here");
  });
}
/** Opens the editor by its address, as from a link, and waits until the form is there. */
export async function openEditor(page: Page, url: string, slug = "match"): Promise<Draft> {
  await page.goto(url + "/edit/" + slug);
  const draft = await draftOn(page);
  await page.waitForFunction(({ doc }) => doc.value, draft);
  return draft;
}
export const make = (draft: Draft, ...edits: Edit[]): Promise<unknown> => draft.evaluate((draft, edits) => { draft.make(edits); }, edits);
/** Waits until the server has confirmed everything that was changed here. */
export const saved = async (page: Page, draft: Draft): Promise<void> => {
  await page.waitForFunction(({ waiting }) => !waiting.value.length, draft);
};

/** The editor looks at the server now, as it does by itself when the signal is back. */
export const lookNow = (page: Page): Promise<void> => page.evaluate(() => { dispatchEvent(new Event("online")); });
/** Waits until it is so. what is for the message when it never happens. */
export async function until(isSo: () => Promise<boolean>, what: string): Promise<void> {
  for (const end = Date.now() + 60_000; !(await isSo()); await new Promise(done => setTimeout(done, 30)))
    assert.ok(Date.now() < end, "this never came: " + what);
}

/** What this device keeps of changes that are not confirmed yet, from all editors of this form, open ones and closed ones. */
export const storedOn = (page: Page, slug = "match"): Promise<Sent[]> => page.evaluate(slug => new Promise<Sent[]>(done => {
  const asked = indexedDB.open("scouting"), found: Sent[] = [];
  asked.onsuccess = () => {
    const work = asked.result.transaction("kv"), all = work.objectStore("kv").openCursor();
    all.onsuccess = () => {
      if (all.result && String(all.result.key).startsWith("edits " + slug + " ")) found.push(...(all.result.value as Drawer).edits);
      all.result?.continue();
    };
    work.oncomplete = () => { asked.result.close(); done(found); };
  };
}), slug);

/** The draft as every editor gets it from the server. */
export async function onServer(stage: Stage, slug = "match"): Promise<{ doc: Doc; edits: Sent[] }> {
  const { doc, edits } = (await designFile(stage.db, slug))!, sent = edits.map(({ edit }) => edit);
  return { doc: replay(doc, sent), edits: sent };
}

/** The next words above the bar, once they come, and whether a sheet still lay over them. No screen reader would hear them then. */
export async function nextNews(page: Page): Promise<() => Promise<[words: string, isBehindSheet: boolean]>> {
  const news = await page.evaluateHandle(() => {
    const line = document.querySelector(".said [role=status]")!, { promise, resolve } = Promise.withResolvers<[string, boolean]>();
    new MutationObserver(() => resolve([line.textContent!, !!document.querySelector("dialog, .rests[inert]")]))
      .observe(line, { childList: true, characterData: true, subtree: true });
    return { promise };
  });
  return () => news.evaluate(({ promise }) => promise);
}

/** What is wrong with one part of the page. Whatever lies below it or beside it has tests of its own. */
export async function faultsIn(page: Page, part: string): Promise<Fault[]> {
  const style = await page.addStyleTag({ content: "body * { visibility: hidden } " + part + ", " + part + " * { visibility: visible }" });
  const faults = await faultsOn(page);
  await style.evaluate(style => (style as HTMLElement).remove());
  return faults;
}
