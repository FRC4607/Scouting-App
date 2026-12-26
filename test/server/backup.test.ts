// The backup counts as done only when the second machine has everything.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import type { Bundle, Status } from "../../src/shared/api.ts";
import { uuid } from "../../src/shared/text.ts";
import { backupWhenDue, isDue, runBackup } from "../../src/server/backup/backup.ts";
import { dumpFolder, dumpName, runProgram } from "../../src/server/backup/dumps.ts";
import { saveSetting, setting } from "../../src/server/db/settings.ts";
import { photoFile } from "../../src/server/files.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { jpeg, tempFolder, type Phone } from "../help/app.ts";
import { goodBackup, onBothWithBackup, secondMachine, sendPhoto, type Mood } from "../help/backup.ts";

const backedUpAt = async (scout: Phone) => (await scout.call<Bundle>("GET", "/api/bundle")).body.backedUpAt;
const status = async (boss: Phone) => (await boss.call<Status>("GET", "/api/admin/status")).body.backup!;

onBothWithBackup("a backup is a dump and every photo on both machines, and photos go over only once", async world => {
  const { scout, boss, data, second, parts } = world;
  const photos = [await sendPhoto(scout), await sendPhoto(scout)], before = Date.now();
  assert.equal(await backedUpAt(scout), null);
  const dump = basename(await goodBackup(parts)), state = (await setting(world.db, "backup"))!;
  assert.deepEqual(readdirSync(dumpFolder(data)), [dump]);
  assert.deepEqual([...second.files.keys()].sort(), ["backups/" + dump, ...photos.map(p => "photos/" + p.id + ".jpg")].sort());
  assert.deepEqual(new Uint8Array(second.files.get("photos/" + photos[0]!.id + ".jpg")!), photos[0]!.bytes);
  assert.deepEqual(new Uint8Array(second.files.get("backups/" + dump)!), new Uint8Array(readFileSync(join(dumpFolder(data), dump))));
  assert.ok(Date.parse((await backedUpAt(scout))!) >= before);
  assert.deepEqual(await status(boss), { at: state.at, copiedAt: state.at, problem: null });
  second.asked.length = 0;
  await sendPhoto(scout);
  await runBackup(parts);
  assert.equal(second.asked.filter(a => a.startsWith("PUT photos/")).length, 1);
});

onBothWithBackup("whatever goes wrong with the copy, it does not count, and the status says so in a sentence", async world => {
  const { scout, boss, second, parts } = world;
  await sendPhoto(scout);
  const moods: [Mood, RegExp][] = [
    ["down", /cannot be reached\. Phones keep their copies/], ["full", /did not take the copy\. It answered 507\./],
    ["lies", /answered something else than the file/], ["cuts", /answered something else than the file/],
    ["sign-in page", /answered something else than the file/], ["moved", /It answered 302\./],
  ];
  for (const [mood, sentence] of moods) {
    second.state.mood = mood;
    second.files.clear();
    const state = await runBackup(parts);
    assert.equal(state.copiedAt, null, mood);
    assert.match((await status(boss)).problem!, sentence, mood);
    assert.ok((await status(boss)).at, "the dump on this machine is there");
    assert.equal(await backedUpAt(scout), null, mood);
    assert.doesNotMatch(JSON.stringify(await status(boss)), /pa:|127\.0\.0\.1|dav|[A-Z]:|\/tmp/, "no address, path or password");
  }
  second.state.mood = "good";
  assert.equal((await runBackup(parts)).problem, null);
  assert.ok(await backedUpAt(scout));
});

onBothWithBackup("a server that ends in the middle of a backup leaves no alarm behind, and the next one begins again at once", async ({ db, boss, parts }) => {
  await goodBackup(parts);
  const before = (await setting(db, "backup"))!, tomorrow = new Date(Date.now() + 25 * 60 * 60_000), end = new AbortController();
  await runBackup({ ...parts, run: async () => { end.abort(); throw end.signal.reason; } }, end.signal);
  assert.deepEqual(await setting(db, "backup"), before);
  assert.equal((await status(boss)).problem, null);
  assert.ok(isDue(before, null, true, tomorrow));
});

onBothWithBackup("one photo that is refused does not hold up the others", async ({ scout, second, parts }) => {
  const [a, b, c] = [await sendPhoto(scout), await sendPhoto(scout), await sendPhoto(scout)];
  second.state.refuses = "photos/" + a.id + ".jpg";
  assert.match((await runBackup(parts)).problem!, /answered 507/);
  assert.deepEqual([a, b, c].map(p => second.files.has("photos/" + p.id + ".jpg")), [false, true, true]);
});

onBothWithBackup("a photo that is gone or damaged keeps the backup open until a phone has sent it again", async world => {
  const { db, scout, boss, data, parts } = world;
  const gone = await sendPhoto(scout), damaged = await sendPhoto(scout);
  rmSync(photoFile(data, gone.id));
  writeFileSync(photoFile(data, damaged.id), jpeg(damaged.bytes.length));
  assert.equal((await runBackup(parts)).copiedAt, null);
  assert.match((await status(boss)).problem!, /^2 photos are missing on this server\. Open the app on the phones/);
  const lacks = async () => (await scout.call(
    "POST", "/api/hello", { photos: [gone, damaged].map(p => ({ id: p.id, report: "", sha256: fingerprint(p.bytes) })) },
  )).body.lacks.photos;
  assert.deepEqual((await lacks()).sort(), [gone.id, damaged.id].sort());
  await sendPhoto(scout, gone.id, gone.bytes);
  await sendPhoto(scout, damaged.id, damaged.bytes);
  assert.deepEqual(await lacks(), []);
  assert.equal((await runBackup(parts)).problem, null);
  const lost = await sendPhoto(scout);
  rmSync(photoFile(data, lost.id));
  await db.query("update app.photos set received_at = now() - interval '31 days' where id = $1", [lost.id]);
  assert.equal((await runBackup(parts)).problem, null, "after a month nobody can send it any more, and the rest must not wait for ever");
});

onBothWithBackup("fourteen daily dumps are kept, and a dump that fails never replaces a good one", async ({ data, parts }) => {
  await runBackup(parts);
  const folder = dumpFolder(data), today = readdirSync(folder)[0]!;
  for (let day = 10; day < 30; day++) writeFileSync(join(folder, dumpName(`2026-01-${day}`, uuid())), "old");
  writeFileSync(join(folder, "notes.txt"), "mine");
  writeFileSync(join(folder, "crashed.part"), "");
  utimesSync(join(folder, "crashed.part"), 0, 0); // long ago
  await runBackup(parts);
  const files = readdirSync(folder).sort(), good = readFileSync(join(folder, today));
  assert.deepEqual([files.length, files[0], files.at(-1)], [15, "notes.txt", today]);
  assert.match(files[1]!, /^scouting-2026-01-17-/);
  for (const run of [
    async () => { throw new Error("no connection"); },
    async (_: string, args: string[]) => writeFileSync(args.find(a => a.startsWith("--file="))!.slice(7), ""),
  ]) {
    assert.match((await runBackup({ ...parts, run })).problem!, /The database could not be saved/);
    assert.deepEqual(readFileSync(join(folder, today)), good);
  }
  assert.deepEqual(readdirSync(folder).sort(), files, "and leaves nothing behind");
});

onBothWithBackup("without a second machine or without pg_dump the status says what to do", async ({ boss, parts }) => {
  await runBackup({ ...parts, second: null });
  assert.match((await status(boss)).problem!, /no second machine for copies.*Set BACKUP_URL/);
  await runBackup({
    ...parts, run: runProgram, address: "postgres://u:p@localhost/x",
  }).then(state => assert.match(state.problem!, /pg_dump is not installed|could not be saved/));
});

onBothWithBackup("a clock that was wrong once neither stops the backups nor makes phones forget what no backup has", async world => {
  const { db, scout, parts } = world;
  const later = new Date(Date.now() + 9 * 365 * 86_400_000).toISOString();
  await saveSetting(db, "backup", { at: later, copiedAt: later, triedAt: later, place: parts.second!.url, problem: null });
  await backupWhenDue({ ...parts, run: async () => { throw new Error("the disk is full"); } });
  assert.equal(await backedUpAt(scout), null);
  await db.query("update app.settings set value = value || '{\"triedAt\": null}' where key = 'backup'"); // an hour later
  await backupWhenDue(parts);
  assert.ok(Math.abs(Date.now() - Date.parse((await backedUpAt(scout))!)) < 60_000);
});

onBothWithBackup("another second machine gets every photo, also those the last one had, before a backup counts again", async world => {
  const { scout, parts, second } = world;
  const { id, bytes } = await sendPhoto(scout), other = await secondMachine();
  try {
    await runBackup(parts);
    other.state.mood = "full";
    await runBackup({ ...parts, second: other.place });
    assert.equal(await backedUpAt(scout), null);
    other.state.mood = "good";
    await goodBackup({ ...parts, second: other.place });
    assert.deepEqual(new Uint8Array(other.files.get("photos/" + id + ".jpg")!), bytes);
    assert.ok(await backedUpAt(scout));
    other.asked.length = second.asked.length = 0;
    await goodBackup({ ...parts, second: other.place });
    assert.deepEqual(other.asked.filter(asked => asked.startsWith("PUT photos/")), [], "and only once");
  } finally {
    await other.close();
  }
});

test("the night, a publish and the hour between two tries decide when a backup is due", () => {
  const at = (time: string) => new Date("2027-03-13T" + time).toISOString();
  const now = (time: string) => new Date("2027-03-13T" + time); // local time, like the clock on the wall
  const state = (copiedAt: string | null, triedAt = copiedAt) => ({ at: copiedAt, copiedAt, triedAt, place: null, problem: null });
  const evening = new Date("2027-03-12T20:00").toISOString();
  const cases: [string, ReturnType<typeof isDue>, boolean][] = [
    ["never saved", isDue(state(null), null, true, now("12:00")), true],
    ["before 3", isDue(state(evening), null, true, now("02:59")), false],
    ["at 3", isDue(state(evening), null, true, now("03:00")), true],
    ["the server was off at 3", isDue(state(evening), null, true, now("09:00")), true],
    ["saved at 3", isDue(state(at("03:00")), null, true, now("23:00")), false],
    ["a publish since, an hour later", isDue(state(at("10:00")), at("10:05"), true, now("11:00")), true],
    ["a publish since, too soon", isDue(state(at("10:00")), at("10:05"), true, now("10:50")), false],
    ["a publish before", isDue(state(at("10:00")), at("09:00"), true, now("12:00")), false],
    ["failed a moment ago", isDue(state(evening, at("03:00")), null, true, now("03:30")), false],
    ["failed an hour ago", isDue(state(evening, at("03:00")), null, true, now("04:00")), true],
    ["dumped but never copied", isDue({ ...state(null, at("03:00")), at: at("03:00") }, null, true, now("05:00")), true],
    ["dumped, and there is no second machine", isDue({ ...state(null, at("03:00")), at: at("03:00") }, null, false, now("05:00")), false],
  ];
  for (const [what, is, should] of cases) assert.equal(is, should, what);
});

test("the password of the database reaches the program through its environment and never as an argument", async () => {
  const file = join(tempFolder(), "env.json");
  const script = "require('fs').writeFileSync(process.argv[1], JSON.stringify([process.argv, process.env]))";
  process.env.BACKUP_PASSWORD = "other secret";
  await runProgram(
    process.execPath as never, ["-e", script, file], "postgres://scout:p%40ss%20word@db.example.org:5433/scou%74ing?sslmode=require",
  );
  delete process.env.BACKUP_PASSWORD;
  const [args, env] = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual([
    env.PGHOST, env.PGPORT, env.PGUSER, env.PGPASSWORD, env.PGDATABASE, env.PGSSLMODE,
  ], ["db.example.org", "5433", "scout", "p@ss word", "scouting", "require"]);
  assert.doesNotMatch(JSON.stringify(args), /ss.+word/);
  assert.equal(env.BACKUP_PASSWORD, undefined, "and it gets no secret it does not need");
  await assert.rejects(
    runProgram(process.execPath as never, ["-e", "console.error('went wrong'); process.exit(3)"], "postgres://u:geheim@h/d"),
    (e: Error) => /ended with 3\. went wrong/.test(e.message) && !/geheim/.test(e.message),
  );
});
