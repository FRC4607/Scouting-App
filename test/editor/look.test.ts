// Name, logo and colors of the app: everything is one tap, and a logo is small enough for every phone. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { LARGEST_LOGO } from "../../src/shared/check.ts";
import { contrast } from "../../src/shared/contrast.ts";
import type { LookDoc } from "../../src/shared/types.ts";
import { LOOKS } from "../../src/app/style/looks.ts";
import { lookVars } from "../../src/app/style/look.ts";
import { resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { brokenIn, inSight } from "../help/screens/canvas.ts";
import { faultsIn, make, onServer, openEditor, saved, until, type Draft } from "../help/screens/draft.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
let page: Page, draft: Draft;
beforeEach(async () => {
  await here.fresh();
  page = await here.admin({ viewport: { width: 1280, height: 900 } });
  draft = await openEditor(page, here.url, "look");
});
afterEach(() => page.context().close());
after(() => assert.deepEqual(here.problems, []));

const logo = (): Promise<string> => draft.evaluate(({ doc }) => (doc.value as LookDoc).logo);
/** All the rest. A failed test would print a logo as thirty thousand letters. */
const look = (): Promise<Omit<LookDoc, "logo">> => draft.evaluate(({ doc }) => ({ ...(doc.value as LookDoc), logo: undefined }));
const undo = () => draft.evaluate(draft => { draft.undo(); });
const isPressed = (name: string) => button(page, name).getAttribute("aria-pressed");

test("every tap changes one thing at once and is one step, and the words say how well the button can be read", async () => {
  const before = await look(), name = page.getByRole("textbox", { name: "Name of the app" });
  await name.press("End");
  await name.pressSequentially(" 9980");
  await button(page, "Red").click();
  await button(page, "Square, Corners").click();
  await button(page, "Large, Text size").click();
  assert.deepEqual(await look(), { ...before, app: "CIS Scouting 9980", accent: "#c4161c", radius: 2, size: "large" });
  assert.deepEqual([await isPressed("Red"), await isPressed("Blue"), await isPressed("Square, Corners"), await isPressed("Large, Text size")], ["true", "false", "true", "true"]);
  await page.getByText("Red. Its words are white and easy to read, contrast 6.0 to 1. It is also the color of the red alliance.").waitFor();
  await button(page, "Yellow").click();
  await page.getByText("Yellow. Its words are black and very easy to read, contrast 14.9 to 1. Alliance red and blue never change").waitFor();
  for (let n = 0; n < 5; n++) await undo();
  assert.deepEqual(await look(), before, "five steps, although the name has five letters more");
});

test("somebody who moves through the colors makes one step of it, and any color stays readable", async () => {
  const before = await look(), other = page.getByLabel("Another color");
  for (const color of ["#777777", "#767676", "#757575"]) {
    await other.fill(color);
    await page.getByText(/^Your own color\. Its words are (black|white) and easy to read, contrast 4\.[5-9] to 1\./).waitFor();
  }
  await undo();
  assert.deepEqual(await look(), before);
});

test("on a phone the settings are open at first, and after Done the keyboard has a place to stand", async () => {
  const phone = await here.admin({ viewport: { width: 390, height: 844 } });
  await openEditor(phone, here.url, "look");
  await button(phone, "Done").click();
  await phone.waitForFunction(() => document.activeElement!.tagName === "H1", null, { timeout: 5000 });
  await phone.context().close();
});

test("the colors that are the same as those of an alliance say so", async () => {
  const { red, blue } = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return { red: style.getPropertyValue("--red"), blue: style.getPropertyValue("--blue") };
  });
  for (const swatch of await page.locator(".colors button").all()) {
    await swatch.click();
    const { accent } = await look(), side = accent === red ? "red" : accent === blue ? "blue" : "";
    assert.equal(await page.getByText("It is also the color of the " + side + " alliance.").count(), side ? 1 : 0, accent);
  }
});

test("a color that somebody picks can be seen on a button at that moment, and the picked one has an edge in the color of the words", async () => {
  for (const [width, height] of [[1280, 720], [390, 844]] as const) {
    await resize(page, width, height);
    if (width === 390 && !(await page.locator(".panel").isVisible())) await button(page, "Look").click();
    const inkOf = (place: string) => page.locator(place).evaluate(one => getComputedStyle(one).borderTopColor);
    await button(page, "Green").click();
    await inSight(page, ".look .main");
    assert.equal(await inkOf(".colors [title=Green]"), "rgb(255, 255, 255)");
    await page.getByLabel("Another color").fill("#00a3a3");
    await inSight(page, ".look .main");
    const sample = page.locator(".look .main");
    assert.equal(await sample.evaluate(one => getComputedStyle(one).backgroundColor), "rgb(0, 163, 163)");
    assert.ok((await sample.boundingBox())!.height >= 44);
    assert.equal(await inkOf(".other input"), "rgb(255, 255, 255)", "a color of one’s own is marked in the same way");
  }
});

test("the button that shows the color has an edge, also when it is as dark as the panel", async () => {
  await button(page, "Dunes").click();
  await button(page, "Black").click();
  const [edge, ground] = await page.locator(".look .main").evaluate(one =>
    [getComputedStyle(one).boxShadow, getComputedStyle(one.closest(".panel")!).backgroundColor]
      .map(words => "#" + (words.match(/\d+/g) ?? []).slice(0, 3).map(part => Number(part).toString(16).padStart(2, "0")).join("")));
  assert.ok(contrast(edge!, ground!) >= 3, edge + " on " + ground);
});

test("on a phone the settings of the look are open from the start", async () => {
  const phone = await here.admin({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await openEditor(phone, here.url, "look");
  await phone.getByLabel("Name of the app").waitFor();
  await button(phone, "Orange").scrollIntoViewIfNeeded();
  await inSight(phone, ".colors");
  await phone.context().close();
});

test("in a contrast theme the picked color keeps its color and has a frame", async () => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "dark" });
  const outline = await page.locator(".colors [aria-pressed=true]").evaluate(one => getComputedStyle(one).outlineStyle);
  assert.equal(outline, "solid");
});

test("each of the three looks changes everything but the name and the logo, in one step", async () => {
  const before = await look(), old = await logo();
  for (const { name, look: ready } of [LOOKS.hex, LOOKS.sunlight]) {
    await button(page, name).click();
    assert.deepEqual(await look(), { ...before, ...ready });
    assert.deepEqual([await isPressed(name), await logo() === old], ["true", true]);
    await undo();
    assert.deepEqual(await look(), before);
  }
});

test("when two admins pick different looks at the same moment, one of them comes out whole", async () => {
  const other = await here.admin({ viewport: { width: 1280, height: 900 }, name: "Priya" }), hers = await openEditor(other, here.url, "look");
  await page.context().setOffline(true); // so that hers does not know of the first one
  await button(page, "Hex").click();
  await button(other, "Sunlight").click();
  await page.context().setOffline(false);
  await saved(page, draft);
  await saved(other, hers);
  const { doc } = await onServer(here, "look"), wanted = [LOOKS.hex, LOOKS.sunlight].find(({ look }) => look.preset === (doc as LookDoc).preset)!;
  assert.deepEqual({ ...doc, ...wanted.look }, doc);
  await other.context().close();
});

/* ---------- the logo ---------- */

/** Drawn in the browser: a photo with all the noise of a real one, or a sign with clear corners. */
const drawn = async (what: "photo" | "sign") => Buffer.from(await page.evaluate(async what => {
  const canvas = new OffscreenCanvas(3000, 2000), pen = canvas.getContext("2d")!;
  pen.fillStyle = "#c4161c";
  if (what === "sign") pen.arc(1500, 1000, 900, 0, 7);
  else {
    const picture = pen.createImageData(3000, 2000);
    picture.data.forEach((_, n) => { picture.data[n] = n % 4 === 3 ? 255 : 90 + n % 60 + Math.random() * 90; });
    pen.putImageData(picture, 0, 0);
  }
  pen.fill();
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: what === "photo" ? "image/jpeg" : "image/png", quality: 0.95 })).arrayBuffer());
  let text = "";
  for (let at = 0; at < bytes.length; at += 30_000) text += String.fromCharCode(...bytes.subarray(at, at + 30_000));
  return btoa(text);
}, what), "base64");
const pick = (name: string, mimeType: string, buffer: Buffer) => page.getByLabel("Choose a picture").setInputFiles({ name, mimeType, buffer });
/** Waits for another logo than this one, and opens it. */
async function next(before: string) {
  await page.waitForFunction(([draft, before]) => (draft.doc.value as LookDoc).logo !== before, [draft, before] as const);
  const made = await logo(), size = await page.evaluate(async logo => {
    const bitmap = await createImageBitmap(await (await fetch(logo)).blob()), pen = new OffscreenCanvas(1, 1).getContext("2d")!;
    pen.drawImage(bitmap, 0, 0);
    return { width: bitmap.width, height: bitmap.height, isClear: pen.getImageData(0, 0, 1, 1).data[3] === 0 };
  }, made);
  return { logo: made, ...size };
}

test("a logo of one color is white on a dark look and black on a light one, and any other stays as it is", async () => {
  const onCanvas = page.locator(".device .head img"), filterOf = (place: typeof onCanvas) => place.evaluate(one => getComputedStyle(one).filter);
  for (const [name, isDark] of [["Dunes", 0], ["Sunlight", 0], ["Hex", 1]] as const) {
    await button(page, name).click();
    await page.waitForFunction(dark => getComputedStyle(document.querySelector(".device .head img")!).filter === `brightness(0) invert(${dark})`, isDark);
    assert.equal(await filterOf(page.locator(".look img")), "brightness(0) invert(1)", "the panel wears the look that is live");
  }
  const sign = (inner: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><circle cx="200" cy="100" r="75"/>${inner}</svg>`);
  for (const [what, inner] of [["with a white part", '<circle cx="200" cy="100" r="40" fill="#fff"/>'], ["red", '<circle cx="200" cy="100" r="80" fill="#c4161c"/>'],
    ["with a ground of its own", '<path d="M0 0h400v200H0z"/>']] as const) {
    const before = await logo();
    await pick("sign.svg", "image/svg+xml", sign(inner));
    await next(before);
    await onCanvas.evaluate(one => (one as HTMLImageElement).decode());
    await page.waitForFunction(() => getComputedStyle(document.querySelector(".device .head img")!).filter === "none");
    assert.equal(await filterOf(page.locator(".look img")), "none", what);
  }
});

test("a photo of several MB, a sign with clear corners and a drawing all become a small logo", async () => {
  const photo = await drawn("photo");
  assert.ok(photo.length > 3_000_000, String(photo.length));
  let before = await logo();
  const drawing = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><circle cx="400" cy="200" r="150"/></svg>');
  for (const [name, type, buffer, isClear] of [
    ["photo.jpg", "image/jpeg", photo, false], ["photo.png", "image/png", photo, false], ["sign.png", "image/png", await drawn("sign"), true],
    ["drawing.svg", "image/svg+xml", drawing, true],
  ] as const) {
    await pick(name, type, buffer);
    const made = await next(before);
    assert.match(made.logo, type === "image/jpeg" ? /^data:image\/jpeg;base64,/ : /^data:image\/png;base64,/, "an SVG can keep a browser busy for minutes");
    assert.ok(made.logo.length <= LARGEST_LOGO && made.width <= 192 && made.width > 60 && made.height < made.width, name + " " + [made.logo.length, made.width, made.height]);
    assert.equal(made.isClear, isClear, name + " keeps what one can see through");
    before = made.logo;
  }
  await saved(page, draft);
  assert.ok(((await onServer(here, "look")).doc as LookDoc).logo === before, "the server takes it");
  assert.ok(await page.locator(".look img").getAttribute("src") === before);
  await button(page, "Remove the logo").click();
  assert.equal(await logo(), "");
  assert.equal(await page.locator(".look img").count(), 0);
  const choose = page.getByLabel("Choose a picture");
  assert.ok(await choose.evaluate(one => one === document.activeElement), "the button is gone, and the keyboard has a new place");
});

test("a logo that no browser can draw is the plain mark", async () => {
  await make(draft, { do: "set", part: "", key: "logo", to: "data:image/png;base64,AAAA" });
  await page.locator(".device .head svg").waitFor();
  assert.equal(await page.locator(".device .head img").count(), 0);
});

test("a file that is no picture is said, the logo stays, and the next one works", async () => {
  const before = await logo();
  await pick("notes.txt", "text/plain", Buffer.from("no picture"));
  await page.getByText("This browser cannot open that file as a picture. Pick a PNG or a JPEG.").waitFor();
  assert.ok(await logo() === before);
  await pick("sign.png", "image/png", await drawn("sign"));
  await next(before);
  assert.equal(await page.getByText("This browser cannot open that file").count(), 0);
});

test("an app without a name cannot go live, and Publish leads to the box for it", async () => {
  const name = page.getByRole("textbox", { name: "Name of the app" });
  await name.fill("");
  await button(page, "Publish").click();
  await page.getByRole("dialog").getByRole("button", { name: "The name of the app must have 1 to 40 letters" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await until(() => name.evaluate(box => box === document.activeElement), "the keyboard in the box");
  await page.keyboard.type("Scouting 9980");
  assert.equal((await look()).app, "Scouting 9980");
});

test("the panel is big enough and readable in every look, from 360 px on", async () => {
  for (const [name, one] of Object.entries(looks)) {
    await page.evaluate(vars => { for (const [key, value] of Object.entries(vars)) document.documentElement.style.setProperty(key, value); }, lookVars(one));
    for (const width of [360, 390, 1280]) for (const letters of ["100%", "150%", "200%"]) {
      await resize(page, width, 900, letters);
      assert.deepEqual([...await faultsIn(page, ".look"), ...await brokenIn(page, ".look")], [], [name, width, letters].join(" "));
    }
  }
});
