// A backup can be put back. Nothing is lost by that, not even by a mistake, and nobody gets in who was sent away.
import assert from "node:assert/strict";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Bundle, Status } from "../../src/shared/api.ts";
import { hashOf } from "../../src/shared/text.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { restore } from "../../src/server/backup/restore.ts";
import type { Db } from "../../src/server/db/open.ts";
import { makeInvite } from "../../src/server/db/people.ts";
import { setting } from "../../src/server/db/settings.ts";
import { runSteps } from "../../src/server/db/steps.ts";
import { photoFile } from "../../src/server/files.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { firstStart } from "../../src/server/start.ts";
import { change, counter, held, itemByColumn, jpeg, Phone, tempFolder } from "../help/app.ts";
import { goodBackup, onBothWithBackup, sendPhoto } from "../help/backup.ts";

/** Everything a person can see of the data. */
async function picture(db: Db, boss: Phone) {
  const { designs, event, seats } = (await boss.call<Bundle>("GET", "/api/bundle")).body;
  const tables = await Promise.all(["match", "pit"].map(slug => db.query("select * from public." + slug + "_reports order by report_id")));
  return { designs, event, seats, tables };
}

onBothWithBackup("a backup that is put back brings data, photos and a new store id, and phones fill up what came after it", async world => {
  const { db, scout, boss, data, second, parts, report, design } = world;
  const old = await report({ auto_cycles: 3 }, { event: "2027test" }), photo = await sendPhoto(scout);
  await scout.send(old);
  const dump = await goodBackup(parts);
  const before = await picture(db, boss);
  const store = (await scout.call<Bundle>("GET", "/api/bundle")).body.store;

  // After the backup: a new version of the form, a report on it, a correction, and a photo.
  const { live } = await design("match"), lost = await change(boss, "match", doc => doc.pages[0].items.push(counter("q_climb01", "Climb")));
  const given = (await scout.call<Bundle>("GET", "/api/bundle")).body.designs[0]!.live; // the same with its seal, as a phone holds it
  const late = await report({ climb: 2 }, { event: "2027test" });
  const again = { ...old, revision: 2, team: "9972" };
  const latePhoto = await sendPhoto(scout);
  await scout.send(late);
  await scout.send(again);

  rmSync(photoFile(data, photo.id));
  rmSync(photoFile(data, latePhoto.id));
  const { photosBack, photosMissing } = await restore(parts, dump);
  assert.deepEqual([photosBack, photosMissing], [1, 0]);
  assert.deepEqual(new Uint8Array(readFileSync(photoFile(data, photo.id))), photo.bytes);
  assert.deepEqual(await picture(db, boss), before);
  const bundle = (await scout.call<Bundle>("GET", "/api/bundle")).body;
  assert.notEqual(bundle.store, store);

  const photos = [photo, latePhoto].map(p => ({ id: p.id, report: "", sha256: fingerprint(p.bytes) }));
  const hello = async () => (await scout.call("POST", "/api/hello", {
    store, versions: [live.id, lost.id], reports: [await held(again), await held(late)], photos,
  })).body;
  assert.deepEqual((await hello()).lacks, { reports: [old.id, late.id], photos: [latePhoto.id], versions: [lost.id] });
  await scout.call("PUT", "/api/versions/" + lost.id, { version: given });
  await scout.send(again);
  await scout.send(late);
  await sendPhoto(scout, latePhoto.id, latePhoto.bytes);
  assert.deepEqual((await hello()).lacks, { reports: [], photos: [], versions: [] });
  assert.equal((await db.query("select answers -> 'q_climb01' as n from app.reports where id = $1", [late.id]))[0]!.n, 2);
  assert.equal((await design("match")).live.id, live.id, "what is live is for an admin to decide");
  assert.equal(lost.hash, await hashOf(lost.doc));
  assert.ok(second.files.size >= 2);
});

onBothWithBackup("a server that went back to an older state never replaces the last good dump", async world => {
  const { db, scout, second, parts, report } = world;
  const older = join(tempFolder(), "older.dump");
  copyFileSync(await goodBackup(parts), older);
  await scout.send(await report());
  const good = await goodBackup(parts), bytes = readFileSync(good);
  await restore(parts, older); // the wrong file, as it happens in a hurry
  const next = await goodBackup(parts); // comes by itself soon after
  assert.notEqual(next, good);
  assert.deepEqual(readFileSync(good), bytes);
  assert.deepEqual(new Uint8Array(second.files.get("backups/" + basename(good))!), new Uint8Array(bytes));
  await restore(parts, good);
  assert.equal((await db.query("select count(*) as n from app.reports"))[0]!.n, 1);
});

onBothWithBackup("a restore does not change who may come in", async ({ db, app, scout, boss, parts, phone }) => {
  const stolen = await phone("Stolen"), used = await makeInvite(db, "Priya"), unused = await makeInvite(db, "Theo");
  const open = async (invite: string, laptop = new Phone(app)) =>
    [laptop, (await laptop.call("POST", "/api/admin/open", { invite, name: "P", installation: laptop.installation })).status] as const;
  await boss.call("PUT", "/api/admin/settings", { exportKey: "new" });
  const dump = await goodBackup(parts);

  const { devices } = (await boss.call<Status>("GET", "/api/admin/status")).body;
  await boss.call("DELETE", "/api/admin/devices/" + devices.find(d => d.name === "Stolen")!.id);
  await boss.call("PUT", "/api/admin/settings", { exportKey: "off", teamCode: "new" }); // because the old ones got around
  const [priya] = await open(used), late = await phone("Late"), code = await setting(db, "teamCode");
  assert.equal((await restore(parts, dump)).peopleFromBackup, false);

  assert.equal((await stolen.call("GET", "/api/bundle")).status, 401);
  assert.deepEqual([(await open(used))[1], (await open(unused))[1]], [403, 200]);
  for (const who of [scout, late, priya]) assert.equal((await who.call("GET", "/api/bundle")).status, 200, "nobody has to join again");
  assert.equal((await boss.call("GET", "/api/admin/status")).status, 200);
  assert.deepEqual([await setting(db, "teamCode"), await setting(db, "exportKey")], [code, null]);
});

onBothWithBackup("on a new machine the people come from the backup, but no link, because it may have been used since", async world => {
  const { db, app, scout, boss, parts } = world, invite = await makeInvite(db, "Priya"), dump = await goodBackup(parts);
  await db.query("drop schema app cascade");
  await runSteps(db);
  await firstStart(db); // somebody has started the server there before
  assert.equal((await restore(parts, dump)).peopleFromBackup, true);
  assert.equal((await scout.call("GET", "/api/bundle")).status, 200);
  assert.equal((await boss.call("GET", "/api/admin/status")).status, 200);
  const laptop = new Phone(app);
  assert.equal((await laptop.call("POST", "/api/admin/open", { invite, name: "P", installation: laptop.installation })).status, 403);
});

onBothWithBackup("a database user who may not make roles can still put a backup back", async ({ db, scout, data, parts }) => {
  const photo = await sendPhoto(scout), dump = await goodBackup(parts);
  rmSync(photoFile(data, photo.id));
  const limited: Db = {
    ...db, query: (sql, params) => (sql.includes("create role") ? Promise.reject(new Error("permission denied")) : db.query(sql, params)),
  };
  assert.equal((await restore({ ...parts, db: limited }, dump)).photosBack, 1);
});

onBothWithBackup("a list of devices that is broken here cannot stop a restore", async ({ db, scout, parts }) => {
  const dump = await goodBackup(parts);
  await db.query("alter table app.devices drop column waiting"); // stands for a damaged database, which is a reason to restore
  assert.equal((await restore(parts, dump)).peopleFromBackup, true);
  assert.equal((await scout.call("GET", "/api/bundle")).status, 200);
});

onBothWithBackup("a restore that fails leaves everything as it was", async ({ db, scout, boss, data, parts, report }) => {
  await scout.send(await report({ auto_cycles: 3 }, { event: "2027test" }));
  const dump = await goodBackup(parts);
  const before = await picture(db, boss);
  const store = (await scout.call<Bundle>("GET", "/api/bundle")).body.store;
  await assert.rejects(
    restore({ ...parts, run: async () => { throw new Error("damaged"); } }, dump),
    /could not be put back\. Everything is as it was before\./,
  );
  assert.deepEqual(await picture(db, boss), before);
  assert.equal((await scout.call<Bundle>("GET", "/api/bundle")).body.store, store);
  await assert.rejects(restore(parts, join(data, "nothing.dump")), /There is no file/);
  writeFileSync(join(data, "photo.dump"), jpeg());
  await assert.rejects(restore(parts, join(data, "photo.dump")), /is not a backup of this app/);
  assert.deepEqual(await picture(db, boss), before);
});

onBothWithBackup("a restore that was interrupted cannot turn into an empty server, and can be repeated", async world => {
  const { db, scout, boss, parts, report } = world;
  await scout.send(await report({ auto_cycles: 3 }, { event: "2027test" }));
  const dump = await goodBackup(parts), before = await picture(db, boss);
  await db.query('drop view match_reports, pit_reports, ranking_reports; alter schema app rename to app_before_restore');
  // This far, and then the power went off.
  await assert.rejects(runSteps(db), /A backup was being put back and that did not finish\. Run the restore again\./);
  await restore(parts, dump);
  assert.deepEqual(await picture(db, boss), before);
});

onBothWithBackup("a backup can be put back on a new machine that has nothing yet", async ({ db, scout, boss, second, parts, report }) => {
  const photo = await sendPhoto(scout);
  await scout.send(await report({ auto_cycles: 3 }, { event: "2027test" }));
  const saved = await goodBackup(parts), before = await picture(db, boss), dump = join(tempFolder(), "from-the-second-machine.dump");
  writeFileSync(dump, second.files.get("backups/" + basename(saved))!);
  await db.query("drop schema app cascade");
  const fresh = tempFolder();
  assert.deepEqual(await restore({ ...parts, data: fresh }, dump), {
    before: null, photosBack: 1, photosMissing: 0, peopleFromBackup: true,
  });
  assert.deepEqual(new Uint8Array(readFileSync(photoFile(fresh, photo.id))), photo.bytes);
  assert.deepEqual(await picture(db, boss), before);
  assert.equal(itemByColumn((before.designs[0]!.live.doc as FormDoc), "auto_cycles").label, "Auto cycles");
});
