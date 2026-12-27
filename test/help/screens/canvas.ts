// Short ways to do in the editor what an admin does there.
import type { BrowserContextOptions, Locator, Page } from "playwright-core";
import type { Edit } from "../../../src/shared/draft.ts";
import { newId } from "../../../src/shared/text.ts";
import { addEdits } from "../../../src/server/db/drafts.ts";
import { button, type setup } from "./setup.ts";

export const LAPTOP = { viewport: { width: 1280, height: 720 } };
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

type Setup = ReturnType<typeof setup>;
type Options = BrowserContextOptions & { name?: string };

/** One more device of an admin, with the editor of this form or screen open. */
export async function edit(here: Setup, slug: string, options: Options = LAPTOP): Promise<Page> {
  const page = await here.admin(options);
  await openEditor(page, slug);
  return page;
}
export const forgetDrafts = (here: Setup): Promise<unknown> => here.db.query("delete from app.draft_edits");
/** For the start of a test: nobody else is there, and nothing but these changes is in any draft. */
export async function begin(here: Setup, slug: string, edits: Edit[] = [], options: Options = LAPTOP): Promise<Page> {
  await Promise.all(here.chrome.contexts().map(context => context.close())); // first, because an open editor sends what it still has
  await here.signOutAll();
  await forgetDrafts(here);
  await change(here, slug, edits);
  return edit(here, slug, options);
}
export async function openEditor(page: Page, slug: string): Promise<void> {
  await page.goto(new URL("/edit/" + slug, page.url()).href);
  await page.locator(".device").waitFor();
  await page.locator(".top [aria-current]").waitFor(); // all tabs come together, with an answer of their own
  await page.waitForFunction(() => !document.querySelector(".rests[inert]"));
}

/* ---------- what is there ---------- */

/** What an item is called on the button that lies over it: "Edit Auto cycles, Counter". */
const NAME = /^Edit (.*), .*?$/;
/** The questions or tiles on the canvas, from the first to the last. */
export async function itemsOn(page: Page): Promise<string[]> {
  const names = await page.locator(".canvas .hit").evaluateAll(all => all.map(one => one.getAttribute("aria-label")!));
  return names.map(name => name.replace(NAME, "$1"));
}
export const itemOn = (page: Page, name: string): Locator => page.locator('.hit[aria-label^="Edit ' + name + ',"]');

/** The line below the version: how saving is going. On a phone it is out of sight while the panel is open. */
export const stateOn = async (page: Page): Promise<string> => (await page.locator(".state span").textContent())!;
export const saved = (page: Page, words = /saved, not published/): Promise<void> =>
  page.locator(".state span", { hasText: words }).waitFor({ state: "attached" });

/** Waits until all of it can be seen, and nothing lies over it but the tools of a picked item. */
export async function inSight(page: Page, place: string): Promise<void> {
  await page.waitForFunction(place => {
    const element = document.querySelector(place)!, { left, right, top, bottom } = element.getBoundingClientRect();
    const x = (left + right) / 2, y = (top + bottom) / 2, sides = [[left + 3, y], [right - 3, y], [x, top + 3], [x, bottom - 3]] as const;
    const own = element.matches(".hit") ? element.parentElement! : element;
    return sides.every(([x, y]) => own.contains(document.elementFromPoint(x, y)));
  }, place, { timeout: 10_000 });
}

/** Words that stand on two lines. In the editor there is room for each of them. measure.ts only names short ones, because a tile can be narrow. */
export const brokenIn = (page: Page, place: string): Promise<string[]> => page.locator(place).evaluate(place => {
  const broken: string[] = [], texts = document.createTreeWalker(place, NodeFilter.SHOW_TEXT), range = document.createRange();
  while (texts.nextNode()) {
    const text = texts.currentNode, element = text.parentElement!;
    if (!element.checkVisibility() || element.closest(".hidden-text, .note b")) continue; // the name of a column is one long word
    for (const { 0: word, index } of text.textContent!.matchAll(/[\p{L}\d]+/gu)) {
      range.setStart(text, index);
      range.setEnd(text, index + word.length);
      const lines = new Set([...range.getClientRects()].filter(({ width }) => width > 1).map(({ top }) => Math.round(top)));
      if (lines.size > 1) broken.push(word);
    }
  }
  return broken;
});

/** As if the panel had many settings: then it takes half of a narrow screen. */
export const fillPanel = (page: Page): Promise<void> => page.locator(".panel .screen-body").evaluate(panel =>
  panel.insertAdjacentHTML("beforeend", "<div style='flex: none; height: 2000px'></div>"));

/** The changes in the draft, as the server has them. */
export async function draftOf(here: Setup, slug: string): Promise<Edit[]> {
  const rows = await here.db.query(`select edit from app.draft_edits e join app.designs d on d.id = e.design
    where d.slug = $1 and not published order by e.id`, [slug]);
  return rows.map(({ edit: { id: _, ...edit } }) => edit as Edit);
}
/** Somebody else changes something, or this admin did so before. */
export const change = (here: Setup, slug: string, edits: Edit[], by = "Sam"): Promise<unknown> =>
  addEdits(here.db, slug, { edits: edits.map(edit => ({ ...edit, id: newId("e") })) }, by);

/* ---------- what an admin does ---------- */

export async function pick(page: Page, name: string): Promise<void> {
  await itemOn(page, name).click();
  await button(page, "Move up").waitFor();
}
export const turnTo = (page: Page, title: string): Promise<void> =>
  page.locator(".canvas .tabs").getByRole("button", { name: title, exact: true }).click();
