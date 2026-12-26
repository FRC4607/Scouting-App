import assert from "node:assert/strict";
import { test } from "node:test";
import type { Locator } from "playwright-core";
import { answerOf, answersOf, holdPhotos, PHONE, picture, turnPage, useGallery } from "../help/widgets/stage.ts";

const { open, openForm, stored, example, button } = useGallery();

const PHOTO = "Empty and answered", ROBOT = "q_photo_whole_robot";
/** The colors of the kept pictures, in their order. */
const colorsIn = (place: Locator) =>
  place.locator('[data-question="' + ROBOT + '"] figure:not(.coming) img').evaluateAll(images =>
    Promise.all(images.map(async image => /fill="(\w+)"/.exec(await (await fetch((image as HTMLImageElement).src)).text())?.[1])));

/* ---------- adding ---------- */

test("a photo is shown while it is made smaller and stored after that", async () => {
  const letGo = await holdPhotos(await open("", PHONE));
  const place = example("photo", PHOTO), question = place.locator('[data-question="' + ROBOT + '"]');
  await question.getByLabel("Take photo, Whole robot").setInputFiles(picture("red"));
  await question.getByText("Making it smaller").waitFor();
  assert.ok(await question.locator(".coming img").evaluate((image: HTMLImageElement) => image.src.startsWith("blob:")));
  assert.equal((await answersOf(place))[ROBOT], null, "not an answer yet");
  await letGo();
  await question.scrollIntoViewIfNeeded(); // a picture is only looked up when somebody gets there
  await question.locator("figure:not(.coming) img").waitFor();
  assert.equal(await question.locator(".coming").count(), 0);
  assert.equal(((await answersOf(place))[ROBOT] as string[]).length, 1);
  assert.deepEqual(await colorsIn(place), ["red"]);
});

test("a photo that is ready after the page was turned is in the report", async () => {
  const page = await openForm("every"), letGo = await holdPhotos(page);
  await turnPage(page, "Next: Small");
  await page.getByLabel("Take photo, Photo").setInputFiles(picture("red"));
  await page.getByText("Making it smaller").waitFor();
  await turnPage(page, "Big");
  await letGo();
  await turnPage(page, "Small");
  await page.locator('[data-question="q_photo_photo"]').scrollIntoViewIfNeeded();
  await page.locator('[data-question="q_photo_photo"] figure:not(.coming) img').waitFor();
  assert.equal(((await stored()).q_photo_photo as string[]).length, 1);
});

test("photos that are added quickly all stay, in their order", async () => {
  const page = await open("", PHONE);
  const place = example("photo", PHOTO), question = place.locator('[data-question="' + ROBOT + '"]');
  await question.getByLabel("Choose photo, Whole robot").setInputFiles([picture("red"), picture("green")]);
  await question.getByLabel("Take photo, Whole robot").setInputFiles(picture("blue"));
  assert.equal(await question.getByLabel("Take photo, Whole robot").count(), 0, "three is the most, also while they are made smaller");
  await question.locator(".coming").first().waitFor({ state: "detached" });
  await page.waitForFunction(() => !document.querySelector('[data-question="q_photo_whole_robot"] .coming'));
  await question.scrollIntoViewIfNeeded();
  await question.locator("img").nth(2).waitFor();
  assert.deepEqual(await colorsIn(place), ["red", "green", "blue"]);
  assert.equal(new Set((await answersOf(place))[ROBOT] as string[]).size, 3);
});

test("more photos than allowed are not taken, and the widget says so", async () => {
  const page = await open("", PHONE);
  const question = example("photo", PHOTO).locator('[data-question="q_photo_drivetrain"]');
  await question.getByLabel("Choose photo, Drivetrain").setInputFiles(["red", "green", "blue"].map(picture));
  await question.getByText("Only 2 more can be added.").waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-question="q_photo_drivetrain"] .coming'));
  assert.equal(((await answersOf(example("photo", PHOTO))).q_photo_drivetrain as string[]).length, 3);
});

test("a photo that cannot be stored leaves the sentence and no picture", async () => {
  await open("", PHONE);
  const place = example("photo", "Refused");
  await place.getByRole("alert").waitFor();
  assert.match(await place.getByRole("alert").innerText(), /no room for more photos/);
  assert.equal(await place.locator("img").count(), 0);
  assert.equal(await answerOf(place), null);
});

test("the camera and the file picker open by finger and by keyboard", async () => {
  for (const way of ["finger", "keyboard"]) {
    const page = await open("", PHONE);
    const question = example("photo", PHOTO).locator('[data-question="' + ROBOT + '"]');
    for (const name of ["Take photo", "Choose photo"]) {
      const opened = page.waitForEvent("filechooser", { timeout: 10_000 });
      if (way === "finger") await question.getByText(name).tap();
      else await question.getByLabel(name + ", Whole robot").press("Enter");
      assert.equal((await opened).isMultiple(), name === "Choose photo");
    }
    await page.context().close();
  }
});

/* ---------- removing ---------- */

test("a photo is only removed after a question", async () => {
  await open("", PHONE);
  const place = example("photo", "Full"), was = (await answerOf(place)) as string[];
  await button("Remove photo 2, Shooter", place).tap();
  assert.deepEqual(await answerOf(place), was);
  await button("Keep it", place).tap();
  assert.deepEqual(await answerOf(place), was);
  await button("Remove photo 2, Shooter", place).tap();
  await button("Remove", place).tap();
  assert.deepEqual(await answerOf(place), [was[0], was[2]]);
  assert.equal(await place.getByLabel("Take photo, Shooter").count(), 1, "there is room again");
});

test("the last photo leaves an empty answer", async () => {
  await open("", PHONE);
  const place = example("photo", "Lost");
  await place.scrollIntoViewIfNeeded();
  await place.getByText("This photo is not on this phone.").waitFor();
  assert.match(await place.innerText(), /This photo is not on this phone\.\s+Take it again\./);
  await button("Remove photo 1, Climber", place).tap();
  await button("Remove", place).tap();
  assert.equal(await answerOf(place), null);
});

test("removing a photo by keyboard never loses the place", async () => {
  const page = await open("", PHONE);
  const place = example("photo", "Full"), focused = () => page.evaluate(() => {
    const element = document.activeElement!;
    return element.getAttribute("aria-label") ?? element.textContent!.trim();
  });
  await place.getByRole("button", { name: "Remove photo 3, Shooter" }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await focused(), "Keep it");
  await page.keyboard.press("Escape");
  assert.equal(await focused(), "Remove photo 3, Shooter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  assert.equal(await focused(), "Take photo, Shooter");
  assert.equal(((await answerOf(place)) as string[]).length, 2);
});
