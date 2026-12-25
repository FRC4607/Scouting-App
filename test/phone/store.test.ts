// Copies of what the server has step back for everything that only this phone has. What the storage does for reports is in drafts.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { joined, scout, smallPhone } from "../help/phone/scout.ts";
import { stage } from "../help/phone/stage.ts";

const { begin, fresh } = stage();

test("copies fill a phone without a word, and the room that is kept for reports stays", async t => {
  const { phone, address, world } = await fresh();
  await smallPhone(phone, address, 20_000_000);
  const page = await joined(phone, address);
  const kept = await page.evaluate(async () => {
    const { hasRoomForPhotos, keepCopy, read } = window.phone.store, keys = () => read(d => d.keys("kv"));
    await hasRoomForPhotos(); // lays down the reserve
    for (const size of [1_000_000, 100_000, 10_000, 1000])
      for (let fits = true; fits;) {
        const bytes = new Uint8Array(size), key = "copy " + crypto.randomUUID();
        for (let i = 0; i < size; i += 65_536) crypto.getRandomValues(bytes.subarray(i, i + 65_536));
        await keepCopy(d => d.put("kv", key, bytes));
        fits = (await keys()).includes(key);
      }
    return keys();
  });
  const copies = kept.filter(key => key.startsWith("copy"));
  assert.ok(copies.length > 0);
  assert.ok(kept.includes("reserve"), "the phone is full, and still nobody has touched it");
  t.diagnostic(copies.length + " copies fitted before");
  world.trick = () => "cut"; // nothing can be sent, so everything has to stay here
  for (let n = 1; n <= 40; n++) await scout(page, "qm" + n, n);
  assert.equal(await page.evaluate(() => window.phone.kept.value.filter(k => k.report).length), 40);
});

test("a copy that cannot be stored is tried once, and nobody is told", async () => {
  const { page } = await begin();
  const tries = await page.evaluate(async () => {
    let tries = 0;
    await window.phone.store.keepCopy(() => {
      tries++;
      throw new DOMException("Full", "QuotaExceededError");
    });
    return tries;
  });
  assert.equal(tries, 1);
});

test("a copy waits until what was asked for before it is stored, also when that takes a second try", async () => {
  const { page } = await begin();
  const last = await page.evaluate(async () => {
    const { keepCopy, read, write } = window.phone.store, real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (...args) { // only the first one goes wrong
      IDBDatabase.prototype.transaction = real;
      const t = real.apply(this, args);
      t.abort();
      return t;
    };
    await Promise.all([write(d => d.put("kv", "last", "report")), keepCopy(d => d.put("kv", "last", "copy"))]);
    return read(d => d.get("kv", "last"));
  });
  assert.equal(last, "copy");
});

test("a copy that gets no answer from the storage gives up, and a tap that waits behind it is told at once", async () => {
  const { page } = await begin();
  const { told, isAtOnce } = await page.evaluate(async () => {
    const { hands, store, waits } = window.phone, heal = hands.hangStorage();
    const gaveUp = store.keepCopy(d => d.put("kv", "copy", 1)).then(() => performance.now());
    const told = await store.write(d => d.put("kv", "tap", 1)).then(() => "stored", (e: Error) => e.message), at = performance.now();
    const isAtOnce = at - (await gaveUp) < waits.storage; // a try of its own would take twice as long
    heal();
    return { told, isAtOnce };
  });
  assert.match(told, /^Not stored/);
  assert.ok(isAtOnce);
});
