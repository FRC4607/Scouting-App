// Photos: made smaller, upright, stored on the phone at once, and never called sent when they are lost.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import {
  allSent, change, chipOf, eventually, hurry, joined, look, open, photo, save, scout, scoutPit, sentence, sentTimes, smallPhone, start,
  tap, until,
} from "../help/phone/scout.ts";
import { stage } from "../help/phone/stage.ts";

const { begin, fresh } = stage();
const bytesHere = (page: Page) => page.evaluate(() => window.phone.store.read(d => d.keys("photos")));

/** What a stored picture looks like: its size, its bytes, and where the white corner is. */
const seen = (page: Page, id: string) => page.evaluate(async id => {
  const bytes = (await window.phone.store.read(d => d.get<ArrayBuffer>("photos", id)))!;
  const bitmap = await createImageBitmap(new Blob([bytes])), { width, height } = bitmap;
  const pen = new OffscreenCanvas(width, height).getContext("2d")!;
  pen.drawImage(bitmap, 0, 0);
  const isWhite = (x: number, y: number) => pen.getImageData(x, y, 1, 1).data.every(v => v > 230);
  const [right, bottom] = [width - 5, height - 5];
  const corners = [["upper left", 4, 4], ["upper right", right, 4], ["lower left", 4, bottom], ["lower right", right, bottom]] as const;
  const white = corners.filter(([, x, y]) => isWhite(x, y)).map(([name]) => name);
  return { width, height, size: bytes.byteLength, type: Object.prototype.toString.call(bytes), white };
}, id);

/* ---------- making them smaller ---------- */

test("a picture of 48 megapixels becomes a small JPEG of 1600 px", async t => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const { photo, before, ms } = await page.evaluate(async id => {
    const canvas = new OffscreenCanvas(8000, 6000), pen = canvas.getContext("2d")!, grain = pen.createImageData(1000, 1000);
    // Like a carpet, which is hard to make small.
    for (let i = 0; i < grain.data.length; i++) grain.data[i] = i % 4 === 3 ? 255 : 90 + ((i * 7919) % 80);
    for (let x = 0; x < 8; x++) for (let y = 0; y < 6; y++) pen.putImageData(grain, x * 1000, y * 1000);
    const file = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.92 }), from = performance.now();
    const photo = await window.phone.keepPhoto(file, { report: id, question: "q_front" });
    return { photo, before: file.size, ms: Math.round(performance.now() - from) };
  }, id);
  const { width, height, size, type } = await seen(page, photo);
  assert.deepEqual([width, height, type], [1600, 1200, "[object ArrayBuffer]"]);
  assert.ok(size < 1_500_000, size + " bytes");
  t.diagnostic(Math.round(before / 1000) + " KB became " + Math.round(size / 1000) + " KB in " + ms + " ms");
});

test("a small picture is not made bigger", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const { width, height } = await seen(page, await photo(page, id, "q_front"));
  assert.deepEqual([width, height], [80, 60]);
});

test("a picture the camera marked as turned is stored upright", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const white: Record<number, string[]> = {};
  for (const turned of [1, 3, 6, 8]) {
    const photo = await page.evaluate(async ([id, turned]) => {
      const plain = new Uint8Array(await (await window.phone.hands.drawing(400, 300)).arrayBuffer());
      // The mark cameras write: an EXIF block with one entry, 0x0112, right after the first two bytes.
      const head = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1];
      const exif = [...head, 1, 18, 0, 3, 0, 0, 0, 1, 0, turned, 0, 0, 0, 0, 0, 0];
      const file = new Blob([plain.slice(0, 2), new Uint8Array(exif), plain.slice(2)], { type: "image/jpeg" });
      return window.phone.keepPhoto(file, { report: id, question: "q_front" });
    }, [id, turned] as const);
    const picture = await seen(page, photo);
    white[turned] = picture.white;
    assert.deepEqual([picture.width, picture.height], turned > 4 ? [300, 400] : [400, 300]);
  }
  assert.deepEqual(white, { 1: ["upper left"], 3: ["lower right"], 6: ["upper right"], 8: ["lower left"] });
});

test("a logo is made smaller in the same way, and one can still see through it", async () => {
  const { page } = await begin();
  const logo = await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(1000, 500);
    canvas.getContext("2d")!.fillRect(500, 0, 500, 500); // nothing is drawn in the left half
    const bytes = await window.phone.shrink(await canvas.convertToBlob(), 256, "image/png"), bitmap = await createImageBitmap(new Blob([bytes]));
    const pen = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d")!;
    pen.drawImage(bitmap, 0, 0);
    const filled = [20, 230].map(x => pen.getImageData(x, 60, 1, 1).data[3]);
    return { size: [bitmap.width, bitmap.height], filled, type: new TextDecoder().decode(bytes.slice(1, 4)) };
  });
  assert.deepEqual(logo, { size: [256, 128], filled: [0, 255], type: "PNG" });
});

test("a file that is not a picture gives a sentence and leaves nothing behind", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit"), before = await look(page, id);
  for (const parts of [["Hello"], [], ["\x00\x00\x00\x18ftypheic"], ["%PDF-1.7"]]) {
    const told = await page.evaluate(async ([id, parts]) => {
      const file = new File(parts, "robot.jpg", { type: "image/jpeg" });
      return window.phone.keepPhoto(file, { report: id, question: "q_front" }).then(() => null, (e: Error) => e.message);
    }, [id, parts] as const);
    assert.equal(told, "This phone cannot open that file as a picture. Take the photo again or pick another one.");
  }
  assert.deepEqual([await bytesHere(page), await page.evaluate(() => window.phone.making.value)], [[], 0]);
  assert.deepEqual((await look(page, id)).draft, before.draft);
  assert.ok(await photo(page, id, "q_front"), "the next good picture works");
});

test("several pictures at once are made one after the other, and all of them are in the draft", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const { most, photos } = await page.evaluate(async id => {
    const { hands, keepPhoto, making } = window.phone, files = await Promise.all([1, 2, 3].map(seed => hands.drawing(900, 700, seed)));
    const work = files.map(file => keepPhoto(file, { report: id, question: "q_front" }));
    return { most: making.value, photos: await Promise.all(work) };
  }, id);
  assert.equal(most, 3);
  assert.deepEqual((await look(page, id)).draft!.answers.q_front, photos);
});

/* ---------- photos and Save ---------- */

test("Save waits for a photo that is still being made smaller, and the report has it", async () => {
  const { page, world } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const steps = await page.evaluate(async id => {
    const { hands, keepPhoto, making } = window.phone, steps: string[] = [], file = await hands.drawing(4000, 3000);
    const work = keepPhoto(file, { report: id, question: "q_front" }).then(() => steps.push("photo"));
    steps.push("making " + making.value);
    await hands.save(id).then(() => steps.push("saved")); // the copy of the screen does not have the photo yet
    await work;
    return steps;
  }, id);
  assert.deepEqual(steps, ["making 1", "photo", "saved"]);
  const { report } = await look(page, id);
  assert.equal((report!.answers.q_front as string[]).length, 1);
  await allSent(page);
  assert.equal(world.photos.size, 1);
});

test("when a photo fails while Save waits for it, the scout is told and nothing is closed", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const told = await page.evaluate(async id => {
    const { hands, keepPhoto } = window.phone;
    const work = keepPhoto(new Blob(["no picture"]), { report: id, question: "q_front" }).catch(() => {});
    const told = await hands.save(id).then(() => null, (e: Error) => e.message);
    await work;
    return told;
  }, id);
  assert.match(told!, /cannot open that file as a picture/);
  assert.equal((await look(page, id)).report, null);
  await save(page, id);
  assert.equal((await look(page, id)).report!.revision, 1);
});

test("a photo is not lost when the scout has gone to another page before it was ready", async () => {
  const { page, world } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const photo = await page.evaluate(async id => {
    const { hands, keepPhoto } = window.phone, work = keepPhoto(await hands.drawing(3000, 2000), { report: id, question: "q_front" });
    await hands.turn(id, 1); // the widget is gone, so nobody adds the photo to the copy of the screen
    await hands.tap(id, "q_notes", "fast");
    const photo = await work;
    await window.phone.picture(photo); // the widget still asks for it before it notices
    await hands.tap(id, "q_notes", "very fast");
    return photo;
  }, id);
  assert.deepEqual((await look(page, id)).draft!.answers.q_front, [photo]);
  await save(page, id);
  const { answers } = (await look(page, id)).report!;
  assert.deepEqual(answers, { q_height: null, q_front: [photo], q_shooter: null, q_intake: null, q_notes: "very fast" });
  await allSent(page);
  assert.ok(world.photos.has(photo));
});

test("a photo the scout takes out is gone, does not come back, and is not sent", async () => {
  const { page, world } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const [out, stays] = [await photo(page, id, "q_front", 1), await photo(page, id, "q_front", 2)];
  await tap(page, id, "q_front", [stays]);
  await tap(page, id, "q_notes", "fast");
  assert.deepEqual((await look(page, id)).draft!.answers.q_front, [stays]);
  await save(page, id);
  assert.deepEqual(await bytesHere(page), [stays]);
  await allSent(page);
  assert.deepEqual([...world.photos.keys()], [stays]);
  assert.ok(!world.photos.has(out));
});

test("a photo the screen only knows from opening the form again can be taken out as well", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  await page.evaluate(async id => {
    const { hands, keepPhoto } = window.phone;
    await keepPhoto(await hands.drawing(), { report: id, question: "q_front" });
  }, id);
  await open(page, id); // the scout opens the form again and sees the photo
  await tap(page, id, "q_front", null);
  assert.equal((await look(page, id)).draft!.answers.q_front, null);
});

test("the photos of a draft that is thrown away go with it, and those of the saved report stay", async () => {
  const { page } = await begin(), first = await start(page, { team: "9971" }, "pit"), { id, photos } = await scoutPit(page, "9975");
  await photo(page, first, "q_front");
  await page.evaluate(id => window.phone.drop(id), first);
  await change(page, id);
  await photo(page, id, "q_shooter");
  await page.evaluate(id => window.phone.drop(id), id);
  assert.deepEqual(await bytesHere(page), photos);
});

/* ---------- lost and refused ---------- */

test("a photo whose bytes are gone is shown as lost and never as sent, and can be taken again", async () => {
  const { page, world } = await begin();
  world.trick = () => "cut";
  const { id, photos } = await scoutPit(page, "9975", ["q_front", "q_shooter"]);
  await page.evaluate(photo => window.phone.store.write(d => d.remove("photos", photo)), photos[0]!);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.equal((await look(page, id)).photos[0]!.state, "lost", "without signal too");
  world.trick = () => null;
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.kept.value[0]!.photos[1]!.state === "sent");
  const { state, trouble, photos: shown } = await look(page, id);
  assert.deepEqual([state, shown.map(p => p.state)], ["trouble", ["lost", "sent"]]);
  assert.equal(trouble, "The photo for Front is lost. Take it again.");
  assert.equal(await chipOf(page), "1 needs attention");
  assert.equal(await page.evaluate(photo => window.phone.picture(photo), photos[0]!), null);

  await change(page, id);
  await tap(page, id, "q_front", null);
  const again = await photo(page, id, "q_front", 7);
  await save(page, id);
  await allSent(page);
  assert.deepEqual([...world.photos.keys()].sort(), [again, photos[1]!].sort());
  assert.deepEqual([(await look(page, id)).state, (await look(page, id)).trouble], ["sent", null]);
});

test("bytes that disappear while the app is open are noticed when the photo should go", async () => {
  const { page, world } = await begin();
  world.trick = () => "cut";
  const { photos } = await scoutPit(page, "9975");
  await page.evaluate(photo => window.phone.store.write(d => d.remove("photos", photo)), photos[0]!);
  world.trick = () => null;
  await page.evaluate(() => window.phone.send());
  await until(page, () => window.phone.chip.value.text === "1 needs attention");
  assert.equal(world.photos.size, 0);
});

for (const trick of [400, 413, "html 413"] as const) {
  test("a photo the server keeps refusing is shown as lost, and the others still arrive: " + trick, async () => {
    const { page, world } = await begin();
    await hurry(page);
    let bad = "";
    world.trick = ({ method, path }) => (method === "PUT" && path.startsWith("/api/photos/") && (bad ||= path) === path ? trick : null);
    const { id, photos } = await scoutPit(page, "9975", ["q_front", "q_shooter", "q_intake"]);
    await until(page, () => window.phone.chip.value.text === "1 needs attention");
    assert.deepEqual((await look(page, id)).photos.map(p => p.state), ["lost", "sent", "sent"]);
    assert.equal(sentTimes(world, photos[0]!), 3, "not for ever");
    assert.equal(await page.evaluate(photo => window.phone.picture(photo), photos[0]!), null, "the widget offers to take it again");
    world.trick = () => null; // the fault was on the server after all
    await page.reload();
    await until(page, () => window.phone.chip.value.text === "All sent");
    assert.equal(world.photos.size, 3);
  });
}

test("a photo is not called lost because its report has not arrived yet", async () => {
  const { page, world } = await begin();
  await hurry(page);
  world.trick = ({ method, path }) => (method !== "PUT" ? null : path.startsWith("/api/reports/") ? 500 : 400);
  const { id, photos } = await scoutPit(page, "9975");
  await eventually(() => sentTimes(world, photos[0]!) >= 5);
  assert.equal((await look(page, id)).photos[0]!.state, "waiting");
  world.trick = () => null;
  await until(page, () => window.phone.chip.value.text === "All sent");
});

test("a picture that is not on this phone comes from the server, and is missing without signal", async () => {
  const { page, world } = await begin(), id = "11111111-2222-4333-8444-555555555555";
  const address = () => page.evaluate(id => window.phone.picture(id), id);
  assert.equal(await address(), null);
  world.photos.set(id, { report: "r", question: "q", sha256: "", bytes: new Uint8Array([0xff, 0xd8]) });
  assert.equal(await address(), "/api/photos/" + id);
  world.trick = () => "cut";
  await page.evaluate(() => window.phone.refresh());
  assert.equal(await address(), null);
});

/* ---------- space ---------- */

test("photos stop before the phone is full, with a sentence, and reports still fit", async t => {
  const { phone, address, world } = await fresh();
  await smallPhone(phone, address, 16_000_000);
  const page = await joined(phone, address), id = await start(page, { team: "9975" }, "pit");
  world.trick = () => "cut"; // nothing can be sent, so everything has to stay here
  const { taken, told } = await page.evaluate(async id => {
    const grain = new OffscreenCanvas(1600, 1200), pen = grain.getContext("2d")!, noise = pen.createImageData(1600, 1200);
    for (let i = 0; i < noise.data.length; i += 65_536) crypto.getRandomValues(noise.data.subarray(i, i + 65_536));
    for (let i = 3; i < noise.data.length; i += 4) noise.data[i] = 255;
    pen.putImageData(noise, 0, 0);
    const file = await grain.convertToBlob({ type: "image/jpeg", quality: 0.95 });
    for (let taken = 0; ; taken++) {
      const told = await window.phone.keepPhoto(file, { report: id, question: "q_front" }).then(() => null, (e: Error) => e.message);
      if (told || taken === 40) return { taken, told };
    }
  }, id);
  assert.match(told!, /^This phone is almost full, so it takes no more photos. Reports still fit./);
  assert.ok(taken > 0);
  t.diagnostic(taken + " photos fitted before");
  await open(page, id);
  await save(page, id);
  for (let n = 1; n <= 40; n++) await scout(page, "qm" + n, n);
  await page.reload();
  await until(page, () => window.phone.session.value === "ready");
  assert.equal(await page.evaluate(() => window.phone.kept.value.filter(k => k.report).length), 41);
  assert.equal(await page.evaluate(() => window.phone.ready.value.space), false);
});

test("a photo that a hanging storage does not take is not blamed on a full phone", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  const told = await page.evaluate(async id => {
    const { hands, keepPhoto } = window.phone, file = await hands.drawing();
    hands.hangStorage();
    return keepPhoto(file, { report: id, question: "q_front" }).then(() => null, (e: Error) => e.message);
  }, id);
  assert.match(told!, /^Not stored, because the storage of this phone did not work/);
});

test("a browser that says there is less than 50 MB left takes no more photos", async () => {
  const { page } = await begin(), id = await start(page, { team: "9975" }, "pit");
  await page.evaluate(() => { navigator.storage.estimate = async () => ({ quota: 149_000_000, usage: 100_000_000 }); });
  const told = await sentence(page, async id => {
    const { hands } = window.phone;
    await hands.photo(id, "q_front", await hands.drawing());
  }, id);
  assert.match(told!, /takes no more photos/);
  await save(page, id);
});
