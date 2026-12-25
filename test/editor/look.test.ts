// Name, logo and colors of the app: everything is one tap, and a logo is small enough for every phone. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { LARGEST_LOGO } from "../../src/shared/check.ts";
import type { LookDoc } from "../../src/shared/types.ts";
import { LOOKS } from "../../src/app/style/looks.ts";
import { lookVars } from "../../src/app/style/look.ts";
import { resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { faultsIn, onServer, openEditor, saved, until, type Draft } from "../help/screens/draft.ts";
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
  await button(page, "Blue").click();
  await button(page, "Square").click();
  await button(page, "Large").click();
  assert.deepEqual(await look(), { ...before, app: "CIS Scouting 9980", accent: "#0b5cad", radius: 2, size: "large" });
  assert.deepEqual([await isPressed("Blue"), await isPressed("Orange"), await isPressed("Square"), await isPressed("Large")], ["true", "false", "true", "true"]);
  await page.getByText("Its words are white and easy to read, contrast 6.7 to 1.").waitFor();
  await button(page, "Yellow").click();
  await page.getByText("Its words are black and very easy to read, contrast 14.9 to 1.").waitFor();
  for (let n = 0; n < 5; n++) await undo();
  assert.deepEqual(await look(), before, "five steps, although the name has five letters more");
});

test("somebody who moves through the colors makes one step of it, and any color stays readable", async () => {
  const before = await look(), other = page.getByLabel("Another color");
  for (const color of ["#777777", "#767676", "#757575"]) {
    await other.fill(color);
    await page.getByText(/^Its words are (black|white) and easy to read, contrast 4\.[5-9] to 1\./).waitFor();
  }
  await undo();
  assert.deepEqual(await look(), before);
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
    for (const width of [360, 390, 1280]) {
      await resize(page, width, 900);
      assert.deepEqual(await faultsIn(page, ".look"), [], name + " " + width);
    }
  }
});
