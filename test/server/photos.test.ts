// A photo counts as here only when its bytes are safe on the disk.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { uuid } from "../../src/shared/text.ts";
import { makePhotoFolder, photoFile, photoFolder, writeSafely } from "../../src/server/files.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { jpeg, makeApp, tempFolder, type Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";

const place = { report: uuid(), question: "q_2bf247312325" };
const put = async (phone: Phone, id: string, bytes: Uint8Array<ArrayBuffer>, more: Record<string, string> = {}) => {
  const answer = await phone.raw("PUT", "/api/photos/" + id, bytes, {
    "content-type": "image/jpeg", "x-report": place.report, "x-question": place.question, "x-sha256": fingerprint(bytes), ...more,
  });
  return { status: answer.status, body: await answer.json() };
};
const lacks = async (phone: Phone, id: string, bytes: Uint8Array) => (await phone.call(
  "POST", "/api/hello", { photos: [{ id, report: place.report, sha256: fingerprint(bytes) }] },
)).body.lacks.photos;

onBoth("a photo is stored, confirmed and shown again", async db => {
  const { phone, data } = await makeApp(db), scout = await phone(), id = uuid(), bytes = jpeg();
  assert.deepEqual(await lacks(scout, id, bytes), [id]);
  assert.deepEqual(await put(scout, id, bytes), { status: 200, body: { id, sha256: fingerprint(bytes) } });
  assert.deepEqual(new Uint8Array(readFileSync(photoFile(data, id))), bytes);
  assert.deepEqual(await lacks(scout, id, bytes), []);
  const shown = await scout.raw("GET", "/api/photos/" + id);
  assert.deepEqual([
    shown.status, shown.headers.get("content-type"), shown.headers.get("x-content-type-options"),
  ], [200, "image/jpeg", "nosniff"]);
  assert.deepEqual(new Uint8Array(await shown.arrayBuffer()), bytes);
  const stored = (await db.query("select report, question, bytes from app.photos where id = $1", [id]))[0];
  assert.deepEqual(stored, { ...place, bytes: bytes.length });
});

onBoth("bytes that do not fit their fingerprint are never confirmed and leave nothing behind", async db => {
  const { phone, data } = await makeApp(db), scout = await phone(), id = uuid(), bytes = jpeg();
  for (const [what, body, more] of [
    ["cut off", bytes.slice(0, 900), { "x-sha256": fingerprint(bytes) }], ["empty", bytes.slice(0, 0), { "x-sha256": fingerprint(bytes) }],
    ["no fingerprint", bytes, { "x-sha256": "" }], ["no report", bytes, { "x-report": "" }],
    ["a web page", new TextEncoder().encode("<html></html>"), {}],
  ] as const) {
    const answer = await put(scout, id, body as Uint8Array<ArrayBuffer>, more);
    assert.deepEqual([answer.status, typeof answer.body.error], [400, "string"], what);
  }
  assert.equal((await put(scout, encodeURIComponent("../../evil"), bytes)).status, 404);
  assert.equal((await put(scout, "not-a-uuid", bytes)).status, 400);
  assert.deepEqual(readdirSync(photoFolder(data)), []);
  assert.deepEqual(await db.query("select id from app.photos"), []);
});

onBoth("a phone hears of every photo that is not here, however many it has, because it takes all others for stored", async db => {
  const { phone } = await makeApp(db), scout = await phone(), photos = Array.from({ length: 1600 }, () => ({ id: uuid(), report: place.report, sha256: "x" }));
  assert.equal((await scout.call("POST", "/api/hello", { photos })).body.lacks.photos.length, 1600);
  const { status, body } = await scout.call("POST", "/api/hello", { photos: [...photos, ...photos, ...photos, ...photos] });
  assert.deepEqual([status, Object.keys(body)], [413, ["error"]], "a list that nobody can have gets no answer from which a phone could learn something false");
});

onBoth("when the file is gone or cut later, the server asks for the photo again and takes it", async db => {
  const { phone, data } = await makeApp(db), scout = await phone(), id = uuid(), bytes = jpeg(), file = photoFile(data, id);
  await put(scout, id, bytes);
  for (const harm of [() => rmSync(file), () => truncateSync(file, 100)]) {
    harm();
    assert.deepEqual(await lacks(scout, id, bytes), [id]);
    assert.equal((await put(scout, id, bytes)).status, 200);
    assert.deepEqual(new Uint8Array(readFileSync(file)), bytes);
    assert.deepEqual(await lacks(scout, id, bytes), []);
  }
  rmSync(file);
  assert.equal((await scout.call("GET", "/api/photos/" + id)).body.error, "This photo is not on the server.");
});

onBoth("sending a photo again changes nothing, and another phone cannot replace it", async db => {
  const { phone, data } = await makeApp(db), scout = await phone(), other = await phone("Mia"), id = uuid(), bytes = jpeg();
  await put(scout, id, bytes);
  const before = await db.query("select * from app.photos");
  assert.equal((await put(scout, id, bytes)).status, 200);
  assert.equal((await put(other, id, bytes)).status, 200, "the same picture is no replacement");
  assert.equal((await put(other, id, jpeg())).status, 400);
  assert.deepEqual(await db.query("select * from app.photos"), before);
  assert.deepEqual(new Uint8Array(readFileSync(photoFile(data, id))), bytes);
});

onBoth("the same photo sent several times at once is written once, and every sender gets the receipt", async db => {
  const { phone, data } = await makeApp(db), scout = await phone(), id = uuid(), bytes = jpeg(200_000);
  const answers = await Promise.all(Array.from({ length: 8 }, () => put(scout, id, bytes)));
  for (const answer of answers) assert.deepEqual(answer, { status: 200, body: { id, sha256: fingerprint(bytes) } });
  assert.deepEqual(readdirSync(photoFolder(data)), [id + ".jpg"]);
  assert.equal((await db.query("select count(*) as n from app.photos"))[0]!.n, 1);
  const other = uuid(), mixed = await Promise.all([put(scout, other, jpeg()), put(scout, other, bytes)]);
  assert.deepEqual(mixed.map(a => a.status), [200, 200]);
  const [known] = await db.query("select sha256 from app.photos where id = $1", [other]);
  assert.equal(fingerprint(readFileSync(photoFile(data, other))), known!.sha256, "whichever came last, its file and its fingerprint are here");
});

onBoth("a photo that comes before its report is welcome", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), later = await report({}, { id: place.report });
  assert.equal((await put(scout, uuid(), jpeg())).status, 200);
  assert.equal((await scout.send(later)).status, 200);
});

onBoth("when the disk is nearly full, photos and odd uploads wait on the phone, and reports still come in", async db => {
  let free = 0.9e9;
  const { phone, report } = await makeApp(db, undefined, async () => free), scout = await phone(), id = uuid(), bytes = jpeg(), sentence = "The server has no room for this right now. It stays on the phone and is sent later.";
  assert.deepEqual(await put(scout, id, bytes), { status: 507, body: { error: sentence } });
  const odd = async () => (await scout.raw("PUT", "/api/reports/" + uuid(), "no report")).status;
  assert.deepEqual([await odd(), await db.query("select id from app.set_aside")], [507, []]);
  const { status, body } = await scout.send(await report());
  assert.deepEqual([status, body.aside], [200, undefined]);
  free = 1.1e9;
  assert.deepEqual([(await put(scout, id, bytes)).status, await odd()], [200, 200]);
  free = 0;
  assert.equal((await put(scout, id, bytes)).status, 200, "what is here already gets its receipt all the same");
});

onBoth("one phone alone cannot fill the disk", async db => {
  const { phone } = await makeApp(db), scout = await phone("Mia"), other = await phone("Theo");
  await db.query("insert into app.photos (id, report, question, installation, sha256, bytes) select 'p_' || n, '', '', $1, '', 1 from generate_series(1, 1999) n", [scout.installation]);
  await db.query("insert into app.set_aside (what, key, hash, raw, why, installation) select 'report', 'k_' || n, '', convert_to(repeat('x', 21000000), 'UTF8'), '', $1 from generate_series(1, 10) n", [scout.installation]);
  const last = uuid(), bytes = jpeg(), odd = async (who: Phone) => (await who.raw("PUT", "/api/versions/v_" + uuid(), "nothing")).status;
  assert.deepEqual([(await put(scout, last, bytes)).status, (await put(scout, uuid(), jpeg())).status, (await put(scout, last, bytes)).status], [200, 507, 200]);
  assert.deepEqual([(await put(other, uuid(), jpeg())).status, await odd(scout), await odd(other)], [200, 507, 200]);
});

onBoth("a tablet that has taken all photos of the event last week takes those of this one too", async db => {
  const { phone } = await makeApp(db), tablet = await phone("Pit tablet");
  await db.query("insert into app.photos (id, report, question, installation, sha256, bytes, received_at) select 'p_' || n, '', '', $1, '', 1, now() - interval '6 days' from generate_series(1, 2000) n", [tablet.installation]);
  assert.equal((await put(tablet, uuid(), jpeg())).status, 200);
});

onBoth("a photo that is far too large is refused with a sentence", async db => {
  const { phone } = await makeApp(db), answer = await put(await phone(), uuid(), jpeg(11 * 1024 * 1024).slice() as Uint8Array<ArrayBuffer>);
  assert.deepEqual(answer, { status: 413, body: { error: "This is too large for the server." } });
});

test("a server that starts clears away old halves, but not those another one beside it is writing right now", () => {
  const data = tempFolder(), hour = 60 * 60 * 1000;
  makePhotoFolder(data);
  for (const [name, age] of [["old.jpg.a1.part", 2 * hour], ["young.jpg.b2.part", 0], ["old.jpg", 2 * hour]] as const) {
    writeFileSync(join(photoFolder(data), name), "x");
    utimesSync(join(photoFolder(data), name), (Date.now() - age) / 1000, (Date.now() - age) / 1000);
  }
  makePhotoFolder(data);
  assert.deepEqual(readdirSync(photoFolder(data)).sort(), ["old.jpg", "young.jpg.b2.part"]);
});

test("a write that fails leaves neither half a file nor a leftover, and the file before it stays", async () => {
  const folder = tempFolder(), file = join(folder, "a.jpg");
  writeFileSync(file, "before");
  await assert.rejects(writeSafely(file, {} as Uint8Array)); // not bytes: the write itself fails
  assert.deepEqual([readdirSync(folder), readFileSync(file, "utf8")], [["a.jpg"], "before"]);
  await writeSafely(file, new TextEncoder().encode("after"));
  assert.deepEqual([readdirSync(folder), readFileSync(file, "utf8")], [["a.jpg"], "after"]);
  assert.equal(existsSync(file + ".part"), false);
});
