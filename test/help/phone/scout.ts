// Short ways to do in the test page what a scout does on a phone.
import type { BrowserContext, Page } from "playwright-core";
import type { Kept, Place } from "../../../src/app/phone/queue.ts";
import type { Answer } from "../../../src/shared/types.ts";
import type {} from "./page/main.ts"; // for window.phone
import type { World } from "./server.ts";

/* ---------- opening and joining ---------- */

/**
 * A phone with little storage. The limit has to be there before the first write, because Chrome remembers for half a minute
 * how much was free. Gives a function that takes the limit away.
 */
export async function smallPhone(phone: BrowserContext, address: string, bytes: number): Promise<() => Promise<void>> {
  const page = await phone.newPage(), session = await phone.newCDPSession(page);
  await page.goto(address + "/icons/favicon.png");
  await session.send("Storage.overrideQuotaForOrigin", { origin: address, quotaSize: bytes });
  return async () => { await session.send("Storage.overrideQuotaForOrigin", { origin: address }); };
}

/** Opens the page and waits until it has read what is on the phone. */
export async function openPage(phone: BrowserContext, address: string): Promise<Page> {
  const page = await phone.newPage();
  await page.goto(address);
  await settled(page);
  return page;
}
/** Patient, because Chrome can keep the storage busy for seconds after another page was closed in the middle of a write. */
export const settled = (page: Page): Promise<void> =>
  page.evaluate(() => window.phone.hands.until(() => window.phone.session.value !== "loading", 240_000));

/** Opens the page and joins. */
export async function joined(phone: BrowserContext, address: string, name = "Avery"): Promise<Page> {
  const page = await openPage(phone, address);
  await page.evaluate(name => window.phone.join("DEMO-DEMO", name), name);
  return page;
}

/** Sends, waits for one complete new pass, and then until everything that is saved is on the server. What was true before does not count. */
export const allSent = (page: Page): Promise<void> => page.evaluate(async () => {
  window.phone.send();
  await navigator.locks.request("send", async () => {}); // comes after the pass that was just asked for
  await window.phone.hands.until(() => window.phone.allSent.value);
});
export const chipOf = (page: Page): Promise<string> => page.evaluate(() => window.phone.chip.value.text);

/* ---------- one report ---------- */

export const RED1 = { match: "qm1", team: "9971", seat: "red1" } as const;

export const start = (page: Page, place: Partial<Place> = RED1, slug = "match"): Promise<string> =>
  page.evaluate(([slug, place]) => window.phone.hands.start(slug, place), [slug, place] as const);
export const open = (page: Page, id: string) => page.evaluate(id => window.phone.hands.open(id), id);
export const tap = (page: Page, id: string, question: string, value: Answer): Promise<void> =>
  page.evaluate(([id, question, value]) => window.phone.hands.tap(id, question, value), [id, question, value] as const);
export const save = (page: Page, id: string): Promise<void> => page.evaluate(id => window.phone.hands.save(id), id);
export const change = (page: Page, id: string): Promise<void> => page.evaluate(id => window.phone.hands.change(id), id);
export const look = (page: Page, id: string): Promise<Kept> => page.evaluate(id => window.phone.hands.look(id), id);
export const stateOf = async (page: Page, id: string): Promise<string> => (await look(page, id)).state;

/** A whole match report, filled in and saved. */
export async function scout(page: Page, match: string, cycles = 3): Promise<string> {
  const id = await start(page, { ...RED1, match });
  await tap(page, id, "q_auto", cycles);
  await save(page, id);
  return id;
}
/** A whole pit report with drawn pictures, taken in the order given. */
export async function scoutPit(page: Page, team: string, questions = ["q_front"]): Promise<{ id: string; photos: string[] }> {
  const id = await start(page, { team }, "pit"), photos: string[] = [];
  for (const [n, question] of questions.entries()) photos.push(await photo(page, id, question, Number(team) + n));
  await save(page, id);
  return { id, photos };
}
export const photo = (page: Page, id: string, question: string, seed = 1): Promise<string> =>
  page.evaluate(async ([id, question, seed]) => {
    const { hands } = window.phone;
    return hands.photo(id, question, await hands.drawing(80, 60, seed));
  }, [id, question, seed] as const);

/* ---------- waiting and looking ---------- */

/** The sentence a promise in the page rejects with, or null. */
export const sentence = (page: Page, work: (id: string) => Promise<unknown>, id = ""): Promise<string | null> =>
  page.evaluate("(" + work + ")(" + JSON.stringify(id) + ").then(() => null, e => e.message)");

export const until = (page: Page, test: () => boolean): Promise<void> => page.evaluate("window.phone.hands.until(" + test + ")");
/** Waits for something on the side of the server. */
export async function eventually(test: () => boolean): Promise<void> {
  for (const end = Date.now() + 60_000; !test(); await new Promise(ok => setTimeout(ok, 5)))
    if (Date.now() > end) throw new Error("Never came true: " + test);
}
/** The app tries again almost at once, so that a test does not have to wait. */
export const hurry = (page: Page, more: Partial<Window["phone"]["waits"]> = {}): Promise<void> =>
  page.evaluate(more => void Object.assign(window.phone.waits, { retry: 20, longest: 100, quiet: 300 }, more), more);

/** How often something was sent to an address that ends like this. */
export const sentTimes = (world: World, id: string): number => world.calls.filter(c => c.method === "PUT" && c.path.endsWith(id)).length;
