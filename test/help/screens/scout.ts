// Short ways to do on a screen what a scout does.
import assert from "node:assert/strict";
import type { BrowserContextOptions, Locator, Page } from "playwright-core";
import type { Report } from "../../../src/shared/types.ts";
import { until } from "./draft.ts";
import type { Stage } from "./stage.ts";

/* ---------- pressing and reading ---------- */

/** For half a second after a change of screen or page nothing can be pressed. */
export const settled = (page: Page): Promise<unknown> =>
  page.waitForFunction(() => !document.querySelector("[inert]") && document.querySelector("h1"));

/** A button or a link by its whole name, or by a pattern. */
export const named = (place: Page | Locator, name: string | RegExp): Locator =>
  place.getByRole("button", { name, exact: true }).or(place.getByRole("link", { name, exact: true })).first();
/** While a sheet is open, nothing behind it can be pressed. */
export async function press(page: Page, name: string | RegExp): Promise<void> {
  await settled(page);
  const sheet = page.locator("dialog[open]");
  await named((await sheet.count()) ? sheet : page, name).click();
  await settled(page);
}
export const isThere = async (page: Page, name: string | RegExp): Promise<boolean> => {
  await settled(page);
  return named(page, name).isVisible();
};

/** What stands in a place on the screen, in one line. */
const words = async (page: Page, place = "body"): Promise<string> =>
  (await page.locator(place).first().innerText()).replace(/\s+/g, " ").trim();

/** Waits until these words stand in this place. */
export async function shows(page: Page, place: string, what: string | RegExp): Promise<void> {
  const fits = (text: string) => (typeof what === "string" ? text === what : what.test(text));
  let text = "";
  for (const end = Date.now() + 60_000; Date.now() < end; await page.waitForTimeout(30)) {
    text = await page.locator(place).first().isVisible() ? await words(page, place) : "";
    if (fits(text)) return;
  }
  if (typeof what === "string") assert.equal(text, what); else assert.match(text, what);
}
/** Waits until a screen with this title is there. */
export const title = (page: Page, what: string | RegExp): Promise<void> => shows(page, "h1", what);

/* ---------- the app ---------- */

export async function open(page: Page, url: string): Promise<void> {
  await page.goto(url).catch(e => { // on a busy computer Chrome sometimes drops the very first page of a new window
    if (/ERR_ABORTED/.test(e.message)) return page.goto(url);
    throw e;
  });
  await settled(page);
}

/** Opens the app, joins, and goes on to the first screen. For an admin that is Setup. */
export async function join(page: Page, url: string, name = "Avery", code = "demo-demo"): Promise<void> {
  await open(page, url);
  await page.fill("[name=code]", code);
  await page.fill("[name=name]", name);
  await press(page, "Join");
  await press(page, /Start scouting|Go to Setup/);
}

/** Picks a robot, although the plan has another scout for it. */
export async function watch(page: Page, seat: string): Promise<void> {
  await press(page, new RegExp("^" + seat));
  if (await page.locator("dialog").count()) await press(page, /^No, I am/);
}

interface Wanted {
  name?: string;
  seat?: string | null; // null for a scout who has not picked a robot yet
  rests?: "real rests";
  more?: BrowserContextOptions;
}
let phones = 0;

/** A phone that has just come to the Scout screen. Every one has a scout of its own, so that a test finds its reports. */
export async function begin(here: Stage, { name = "Scout" + ++phones, seat = "Red 2", rests, more }: Wanted = {}) {
  const page = await here.phone(more, rests);
  await join(page, here.url, name);
  if (seat) await watch(page, seat);
  return { page, name, end: (): Promise<void> => page.context().close() };
}

/** The chip on every screen says how sending is going. */
export const chipSays = (page: Page, what: string): Promise<void> => page.locator(".chip", { hasText: what }).waitFor();

/** Opens My reports and waits there until the app itself is on the phone. From then on it opens without signal. */
export async function storeApp(page: Page): Promise<void> {
  await open(page, new URL("/mine", page.url()).href);
  await page.locator("li", { hasText: "App stored on this phone" }).getByText("is done").waitFor({ state: "attached" });
}

/** Waits until the browser has the next version of the app. page.waitForFunction cannot do this: it takes any promise for a yes. */
export const newVersionWaits = (page: Page): Promise<void> =>
  until(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting), "a new version of the app");

/** The phone asks the server now, and gets what is new. */
export const lookAtServer = (page: Page): Promise<void> => page.evaluate(() => { dispatchEvent(new Event("online")); });

/** All reports on the server that this scout has sent, oldest first. */
export async function reportsBy(stage: Stage, scout: string): Promise<Report[]> {
  const sql = "select sent from app.reports where scout = $1 and installation <> 'demo' order by received_at";
  return (await stage.db.query<{ sent: Report }>(sql, [scout])).map(row => row.sent);
}

/* ---------- a match ---------- */

/** The card with the next match. */
export const next = (page: Page, what: RegExp): Promise<void> => shows(page, "[aria-label='Next match']", what);

/** From the Scout screen: fills in and saves the report about one match of the short list or the next match. */
export async function scoutNext(page: Page, cycles: number): Promise<void> {
  await press(page, "Start scouting");
  await countAndSave(page, cycles);
}
/** In an open match form: counts teleop cycles and saves. */
export async function countAndSave(page: Page, cycles: number): Promise<void> {
  await settled(page);
  await tap(page, TELEOP, cycles);
  await press(page, "Next: Finish");
  await press(page, "Save report");
}

/* The buttons and the ids of src/server/start/match.json. */
export const AUTO = "Auto cycles, add one", TELEOP = "Teleop cycles, add one";
export const AUTO_ID = "q_7b5aaf2d2d76", TELEOP_ID = "q_c7dba2f1fc3d", BROKE_ID = "q_26460decf7eb";
export const DRIVER_ID = "q_02ba894c41f4", DEFENSE_ID = "q_4f7c788a5062", COMMENTS_ID = "q_070edfe5ee0f";

/** The form of Q9 is open, on a phone that watches Red 2. sent() waits until everything is sent, and gives what the server has from this scout. */
export async function openForm(here: Stage, wanted: Wanted = {}) {
  const phone = await begin(here, wanted), { page, name } = phone;
  await press(page, /^Q9 9978/);
  await bumper(page, /9978 Static Shock Q9 Red 2/);
  const sent = async (): Promise<Report[]> => {
    await chipSays(page, "All sent");
    return reportsBy(here, name);
  };
  return { ...phone, sent };
}

/** The list of counts before saving: "Auto cycles Not tapped 0, Teleop cycles 2". innerText does not see the numbers, because they are fields. */
export const countsOn = async (page: Page): Promise<string> => {
  await settled(page);
  return page.locator("[aria-label='Check the counts'] .row").evaluateAll(rows => (rows as HTMLElement[]).map(row =>
    [row.innerText, row.querySelector("input")?.value].join(" ").replace(/\s+/g, " ").trim()).join(", "));
};

/** The bumper of the open form, not the one on the Scout screen. */
export const bumper = (page: Page, what: RegExp): Promise<void> => shows(page, ".rests > .bumper", what);
export const undo = (page: Page, what: string): Promise<void> => shows(page, ".undo small", what);
export async function tap(page: Page, name: string, times = 1): Promise<void> {
  for (let n = 0; n < times; n++) await page.getByRole("button", { name, exact: true }).click();
}

/* ---------- photos ---------- */

interface Picture {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** Drawn pictures in the size of a phone camera, as files for the photo buttons. Every seed gives another robot. */
export async function pictures(page: Page, count: number, width = 4000, height = 3000): Promise<Picture[]> {
  const all: Picture[] = [];
  for (let seed = 1; seed <= count; seed++) {
    const text = await page.evaluate(async ([seed, width, height]) => {
      const canvas = new OffscreenCanvas(width, height), pen = canvas.getContext("2d")!;
      const paint = (color: string, x: number, y: number, w: number, h: number) => {
        pen.fillStyle = color;
        pen.fillRect(x * width, y * height, w * width, h * height);
      };
      paint("#cfd2d2", 0, 0, 1, 1);
      paint("#a7abaa", 0, 0.7, 1, 0.3);
      paint("hsl(" + (seed * 67) % 360 + " 45% 45%)", 0.3, 0.3, 0.4, 0.35);
      paint(seed % 2 ? "#c4161c" : "#0b5cad", 0.2, 0.6, 0.6, 0.14);
      for (let n = 0; n < 300; n++) paint("rgb(0 0 0 / .1)", ((n * 37 + seed) % 100) / 100, ((n * 61) % 100) / 100, 0.02, 0.015);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 })).arrayBuffer());
      let text = "";
      for (let at = 0; at < bytes.length; at += 30_000) text += String.fromCharCode(...bytes.subarray(at, at + 30_000));
      return btoa(text);
    }, [seed, width, height] as const);
    all.push({ name: "robot" + seed + ".jpg", mimeType: "image/jpeg", buffer: Buffer.from(text, "base64") });
  }
  return all;
}

/** From now on no photo is ready before the function that comes back is called. So a busy computer cannot take away what a test wants to see. */
export async function holdPhotos(page: Page): Promise<() => Promise<void>> {
  const letGo = await page.evaluateHandle(() => {
    const real = HTMLCanvasElement.prototype.toBlob, { promise, resolve } = Promise.withResolvers<void>();
    HTMLCanvasElement.prototype.toBlob = function (...wishes) { void promise.then(() => real.apply(this, wishes)); };
    return resolve;
  });
  return () => letGo.evaluate(resolve => resolve());
}

/** Picks files for a photo question, as from the album of the phone. */
export const choose = (page: Page, question: string, files: Picture[]): Promise<void> =>
  page.locator('input[aria-label="Choose photo, ' + question + '"]').setInputFiles(files);
