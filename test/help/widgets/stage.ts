// What the tests of the widgets need: the gallery, which shows every widget in every state, and Chrome.
import assert from "node:assert/strict";
import { after, afterEach, before } from "node:test";
import type { Browser, Locator, Page } from "playwright-core";
import type { Answer, Answers } from "../../../src/shared/types.ts";
import { newDevice, startChrome, watch } from "../browser.ts";
import { listen, type SmallServer } from "../ports.ts";
import type { FormName } from "../samples.ts";
import { buildSite } from "../site.ts";

/**
 * Damaged reports hold answers of the wrong kind. Vue says so in development, and the widgets have to cope with them.
 * And one setting in the gallery is damaged so badly that no widget can draw it. PageView says that.
 */
const DAMAGED = /type check failed for prop "modelValue"|A damaged setting/;

interface Screen {
  width: number;
  height: number;
  touch?: boolean;
}
export const PHONE: Screen = { width: 390, height: 844, touch: true };
export const LAPTOP: Screen = { width: 1280, height: 800 };

/** A picture file for tests: one color, drawn, so that no file is needed. */
export const picture = (color: string) => ({
  name: color + ".svg", mimeType: "image/svg+xml",
  buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><path fill="' + color + '" d="M0 0h4v3H0z"/></svg>'),
});

/** What was answered so far in a form or an example of the gallery, as it would be stored. */
export const answersOf = async (place: Locator): Promise<Answers> => JSON.parse((await place.getAttribute("data-answers"))!);

/** The answer of an example with only one question. */
export const answerOf = async (place: Locator): Promise<Answer | undefined> => Object.values(await answersOf(place))[0];
/** Changes an answer behind the back of the widget, as another tab or a newer schedule would. */
export const changeOutside = (place: Locator, question: string, value: unknown): Promise<unknown> =>
  place.evaluate((element, detail) => element.dispatchEvent(new CustomEvent("outside", { detail })), { question, value });

/** Changes the settings of a question, as somebody does in the editor. */
export const changeSettings = (place: Locator, question: string, set: object): Promise<unknown> =>
  place.evaluate((element, detail) => element.dispatchEvent(new CustomEvent("settings", { detail })), { question, set });

/**
 * One gallery and one Chrome for all tests of a file. The functions look at the page that was opened last.
 * After the last test, no page may have had an error, a warning or a wish for something from another server.
 */
export function useGallery(kind: "production" | "development" = "development") {
  let server: SmallServer, browser: Browser, page: Page, origin: string;
  const problems: string[] = [];

  before(async () => {
    const site = await buildSite("widgets/page", kind);
    server = await listen((request, response) => void site.answer(request, response));
    origin = server.base;
    browser = await startChrome();
    // On a busy machine a new Chrome may need a minute for its first page. No test should fail because of that.
    await (await browser.newPage()).goto(origin, { timeout: 180_000 });
  });
  afterEach(() => Promise.all(browser.contexts().map(context => context.close())));
  after(async () => {
    await browser?.close();
    await server?.close();
    assert.deepEqual([...new Set(problems)], []);
  });

  /** With these words behind the question mark, such as "look=hex" or "form=match". */
  async function open(query: string, { width, height, touch = false }: Screen): Promise<Page> {
    const context = await newDevice(browser, { viewport: { width, height }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 2 });
    page = await context.newPage();
    await page.addInitScript(() => addEventListener("error", event => console.error(event.message))); // some errors only show up here
    watch(page, problems, DAMAGED);
    page.on("request", asked => {
      if (/^(http|ws)/.test(asked.url()) && !asked.url().startsWith(origin)) problems.push("asked for " + asked.url());
    });
    await page.goto(origin + "/?" + query);
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  return {
    open,
    /** A form that fills the screen. It starts with these answers, as a draft or a saved report would. */
    openForm: (form: FormName, answers: object = {}, screen = PHONE) =>
      open("form=" + form + "&answers=" + encodeURIComponent(JSON.stringify(answers)), screen),
    /** What was answered so far in the form that fills the screen. */
    stored: () => answersOf(page.locator(".screen")),
    /** One example of the gallery. Sections use the same names for the same states. */
    example: (section: string, name: string) => page.locator("#" + section + ' [data-example="' + name + '"]'),
    button: (name: string, place: Page | Locator = page) => place.getByRole("button", { name, exact: true }),
  };
}

/** From now on no photo is ready before the function that comes back is called. */
export async function holdPhotos(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => { window.heldPhotos = Promise.withResolvers(); });
  return () => page.evaluate(() => window.heldPhotos!.resolve());
}

/** Turns to another page of a form and waits until it can be pressed. The screen puts the focus on its title then. */
export async function turnPage(page: Page, button: string): Promise<void> {
  await page.getByRole("button", { name: button, exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
}
