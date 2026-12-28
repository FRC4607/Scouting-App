// The photos of a robot: one shown large and the way back, photos without signal, and photos that are still on the phone that took them.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Locator, Page, Route } from "playwright-core";
import { breathe } from "../help/hands.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow } from "../help/screens/event.ts";
import { lines } from "../help/screens/results.ts";
import { begin, chipSays, choose, join, lookAtServer, open, pictures, press, settled } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const ADDRESS = "/results/team/9974";
const gallery = (page: Page): Locator => page.getByRole("group", { name: "Photos", exact: true });
const photo = (page: Page, name: string): Locator => gallery(page).getByRole("button", { name, exact: true });
const large = (page: Page): Locator => page.getByRole("dialog");
const names = (page: Page): Promise<string[]> => lines(page, ".gallery li button");
/** Goes to the picture, waits until it is really there, and gives its width on the screen. */
const widthOf = async (place: Locator): Promise<number> => {
  await place.locator("figure").scrollIntoViewIfNeeded();
  return place.locator("img").evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return image.getBoundingClientRect().width;
  });
};

/** Dana takes two photos of the whole robot and one of the intake, and loses the signal after so many of them. sizes: of the first ones. */
async function photograph(sent = 3, sizes: [width: number, height: number][] = []) {
  const { page, end } = await begin(here, { name: "Dana", seat: null }), files = await pictures(page, 3, 1600, 1200);
  for (const [n, [width, height]] of sizes.entries()) files[n] = (await pictures(page, 1, width, height))[0]!;
  let left = sent;
  await page.route("**/api/photos/*", route => (route.request().method() === "PUT" && left-- <= 0 ? route.abort() : route.continue()));
  await press(page, "Pits");
  await press(page, /^9974 /);
  await press(page, "Photos");
  await choose(page, "Whole robot", files.slice(0, 2));
  await choose(page, "Intake", files.slice(2));
  await press(page, "Save report");
  await chipSays(page, sent < 3 ? "1 waiting" : "All sent");
  const sendRest = async () => {
    await page.unrouteAll();
    await lookAtServer(page);
    await chipSays(page, "All sent");
  };
  return { sendRest, end };
}

test("every photo has its question below it, a tap shows one large, and there are three ways back", async () => {
  await (await photograph()).end();
  const page = await here.admin();
  await open(page, here.url + "/results/board");
  await open(page, here.url + ADDRESS);
  await gallery(page).waitFor();
  assert.deepEqual(await names(page), ["Whole robot photo 1", "Whole robot photo 2", "Intake photo 1"]);
  const small = await widthOf(photo(page, "Whole robot photo 2"));
  for (const way of ["button", "Escape", "the phone goes back"]) {
    await photo(page, "Whole robot photo 2").click();
    await settled(page);
    assert.equal(await large(page).getByRole("heading").innerText(), "9974, Whole robot");
    assert.ok(await widthOf(large(page)) > small * 1.8);
    if (way === "button") await press(page, "Back to all photos");
    else if (way === "Escape") await page.keyboard.press("Escape");
    else await page.goBack();
    await large(page).waitFor({ state: "detached" });
    await settled(page);
    assert.equal(new URL(page.url()).pathname, ADDRESS, way);
    assert.match(await page.evaluate(() => document.activeElement!.textContent!), /Whole robot photo 2/, way);
  }
  await page.goBack();
  assert.equal(new URL(page.url()).pathname, "/results/board", "a photo that was closed leaves nothing behind");
  await page.context().close();
});

test("a photo is only asked for when somebody gets there, also with a weak signal, because that is needed for the reports", async () => {
  await (await photograph()).end();
  const page = await here.admin(), line = await page.context().newCDPSession(page), asked: string[] = [];
  page.on("request", request => { if (request.url().includes("/api/photos/")) asked.push(request.method()); });
  await line.send("Network.enable");
  const weak = { offline: false, latency: 300, downloadThroughput: 50_000, uploadThroughput: 50_000 };
  await line.send("Network.emulateNetworkConditions", { ...weak, connectionType: "cellular3g" });
  await open(page, here.url + ADDRESS);
  await gallery(page).waitFor();
  await page.waitForTimeout(1500);
  assert.equal(asked.join(), "");
  await widthOf(photo(page, "Whole robot photo 1"));
  assert.match(asked.join(), /HEAD.*GET/);
  await page.context().close();
});

test("the sheet of a photo opens once in its final size, whether the phone was held upright or not", async () => {
  await (await photograph(3, [[1600, 1200], [1200, 1600]])).end();
  const page = await here.admin();
  await open(page, here.url + ADDRESS);
  for (const name of ["Whole robot photo 1", "Whole robot photo 2"]) {
    await widthOf(photo(page, name));
    await page.evaluate(() => {
      const seen = new Set<number>(), look = () => {
        const sheet = document.querySelector("dialog");
        if (sheet) seen.add(Math.round(sheet.getBoundingClientRect().height));
        requestAnimationFrame(look);
      };
      look();
      Object.assign(window, { seen });
    });
    await photo(page, name).click();
    await widthOf(large(page));
    await breathe(page);
    const heights = await page.evaluate(() => [...(window as unknown as { seen: Set<number> }).seen]);
    assert.equal(heights.length, 1, name + ": " + heights.join(", "));
    await press(page, "Back to all photos");
  }
  await page.context().close();
});

test("whoever turns the phone or zooms in sees more of a large photo, and not less", async () => {
  await (await photograph()).end();
  const page = await here.admin();
  await open(page, here.url + ADDRESS);
  await photo(page, "Whole robot photo 1").click();
  const upright = await widthOf(large(page));
  await resize(page, 844, 340); // the bars of the browser take their part
  assert.ok(await widthOf(large(page)) >= upright);
  await press(page, "Back to all photos");
  await resize(page, 320, 180); // a laptop at 400 percent
  const small = await widthOf(photo(page, "Whole robot photo 1"));
  await photo(page, "Whole robot photo 1").click();
  assert.ok(await widthOf(large(page)) > small * 1.3);
  await page.context().close();
});

/** Every twenty seconds a photo that is not here yet is looked for. From the next page on that is soon, or never. */
const lookAgain = (page: Page, how: "soon" | "never"): Promise<unknown> => page.addInitScript(how => {
  const real = window.setInterval.bind(window);
  const patched = (work: () => void, ms?: number) => (ms !== 20_000 ? real(work, ms) : how === "soon" ? real(work, 200) : 0);
  window.setInterval = patched as typeof setInterval;
}, how);

test("without signal the photos say that they need it, and they come by themselves as soon as it is back", async () => {
  await (await photograph()).end();
  const page = await here.admin();
  await lookAgain(page, "never");
  await open(page, here.url + ADDRESS);
  await widthOf(photo(page, "Intake photo 1"));
  await press(page, "Scout");
  await page.context().setOffline(true);
  await page.goBack();
  await gallery(page).scrollIntoViewIfNeeded();
  await photo(page, "Needs signal Intake photo 1").click();
  await large(page).getByText("Photos need signal. This one comes by itself when there is some.").waitFor();
  await press(page, "Back to all photos");
  await page.context().setOffline(false);
  await widthOf(photo(page, "Intake photo 1"));
  assert.deepEqual(await names(page), ["Whole robot photo 1", "Whole robot photo 2", "Intake photo 1"]);
  await page.context().close();
});

for (const [method, what] of [["HEAD", "the question for a photo"], ["GET", "the photo itself"]] as const)
  test("when " + what + " gets lost on the way, nobody reads that it was not sent yet, and it comes by itself", async () => {
    await (await photograph()).end();
    const page = await here.admin(), isLost = (route: Route) => route.request().method() === method;
    await lookAgain(page, "soon");
    await page.route("**/api/photos/*", route => (isLost(route) ? route.abort() : route.continue()));
    await open(page, here.url + ADDRESS);
    await gallery(page).scrollIntoViewIfNeeded();
    await photo(page, "Needs signal Intake photo 1").click();
    await large(page).getByText("Photos need signal. This one comes by itself when there is some.").waitFor();
    assert.deepEqual(await lines(page, ".state > span"), ["Updated just now."], "the signal is good enough for everything else");
    await page.unrouteAll();
    await widthOf(large(page));
    await press(page, "Back to all photos");
    await widthOf(photo(page, "Intake photo 1"));
    await page.context().close();
  });

test("a photo that has not been sent yet says on whose phone it is, and shows up as soon as it is here", async () => {
  const dana = await photograph(2), page = await here.admin();
  await lookAgain(page, "soon");
  await open(page, here.url + ADDRESS);
  await gallery(page).scrollIntoViewIfNeeded();
  await photo(page, "Not sent yet Intake photo 1").click();
  await large(page).getByText("This photo is still on Dana’s phone. Take it to a signal and open the app there.").waitFor();
  await dana.sendRest();
  await widthOf(large(page));
  await press(page, "Back to all photos");
  await widthOf(photo(page, "Intake photo 1"));
  await page.context().close();
  await dana.end();
});

test("an old answer that comes later than the photo does not take it away again", async () => {
  const dana = await photograph(2), page = await here.admin();
  await lookAgain(page, "soon");
  await open(page, here.url + ADDRESS);
  await gallery(page).scrollIntoViewIfNeeded();
  await photo(page, "Not sent yet Intake photo 1").waitFor();
  const { promise, resolve } = Promise.withResolvers<Route>();
  await page.route("**/api/photos/*", resolve, { times: 1 });
  const held = await promise, answer = await held.fetch(); // the server does not have it yet
  await dana.sendRest();
  await widthOf(photo(page, "Intake photo 1"));
  await page.evaluate(() => new MutationObserver(changes => {
    if (changes.some(({ removedNodes }) => [...removedNodes].some(node => node instanceof HTMLImageElement))) document.title += " gone";
  }).observe(document.querySelector(".gallery")!, { childList: true, subtree: true }));
  await Promise.all([page.waitForEvent("requestfinished", request => request === held.request()), held.fulfill({ response: answer })]);
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.doesNotMatch(await page.title(), /gone/);
  await page.context().close();
  await dana.end();
});

test("scouts see the photos too, but not who has one that is missing", async () => {
  const dana = await photograph(2), page = await here.phone();
  await join(page, here.url, "Kim");
  await open(page, here.url + ADDRESS);
  await widthOf(photo(page, "Whole robot photo 1"));
  await photo(page, "Not sent yet Intake photo 1").click();
  await large(page).getByText("This photo is still on the phone that took it.").waitFor();
  await page.context().close();
  await dana.end();
});

test("a robot nobody has taken a photo of says so", async () => {
  const page = await here.admin();
  await open(page, here.url + ADDRESS);
  await gallery(page).getByText("No photos yet").waitFor();
  await page.context().close();
});

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " photos, also a large one and one that is missing, are readable and inside the screen from 320 to 1280 px", async () => {
    await publishNow(here, "look", () => look);
    const dana = await photograph(2), page = await here.admin();
    await open(page, here.url + ADDRESS);
    const measure = async (what: string) => {
      for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]] as const) for (const text of ["100%", "200%"]) {
        await resize(page, width, height, text);
        assert.deepEqual(await faultsOn(page), [], [name, what, width, text].join(" "));
      }
    };
    await measure("all");
    const frames = await gallery(page).locator("figure > *").evaluateAll(places => places.map(place => getComputedStyle(place).borderTopStyle));
    assert.deepEqual(frames, ["solid", "solid", "solid"], "the place of a photo can be seen, also as long as nothing is in it");
    // What lies below a large photo cannot be read.
    await page.addStyleTag({ content: ".screen { visibility: hidden } dialog[open] { visibility: visible }" });
    for (const [n, title] of ["Whole robot", "Intake"].entries()) {
      await page.locator(".gallery li button").nth(n * 2).evaluate((button: HTMLButtonElement) => button.click());
      await large(page).getByRole("heading", { name: "9974, " + title }).waitFor();
      await settled(page);
      await measure(title);
      await page.keyboard.press("Escape");
      await settled(page);
    }
    await page.context().close();
    await dana.end();
  });
