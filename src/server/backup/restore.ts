// Puts a backup back. What was there before is saved in a file first, so a mistake can be undone.
import { existsSync } from "node:fs";
import { uuid, UUID } from "../../shared/text.ts";
import { allPhotos } from "../db/photos.ts";
import { countLost, keepPeople, moveAside, moveBack } from "../db/replace.ts";
import { saveSetting, writeLog } from "../db/settings.ts";
import { hasTables, runSteps } from "../db/steps.ts";
import { prepareTools, updateViews } from "../db/views.ts";
import { logProblem } from "../errors.ts";
import { hasPhoto, makePhotoFolder, photoFile, writeSafely } from "../files.ts";
import { fingerprint } from "../signin.ts";
import { firstStart } from "../start.ts";
import type { BackupParts } from "./backup.ts";
import { databaseName, isDump, makeDump } from "./dumps.ts";
import { getFile } from "./webdav.ts";

interface Restored {
  before: string | null; // file with what was here before; null when there was nothing, or when it could not be saved
  photosBack: number; // brought back from the second machine
  photosMissing: number; // phones that still have them will be asked
  peopleFromBackup: boolean; // who may come in is as old as the backup too, because this machine knew nobody
  lost: Awaited<ReturnType<typeof countLost>>; // made since the backup, and only in the file from before
}

export async function restore(parts: BackupParts, file: string): Promise<Restored> {
  const { db, address, run } = parts;
  if (!existsSync(file)) throw new Error("There is no file " + file + ".");
  if (!isDump(file)) throw new Error("The file " + file + " is not a backup of this app.");
  const before = await saveBefore(parts);
  await moveAside(db);
  try {
    // In one transaction: a phone that sends something right now meets either no tables or all of them.
    const args = ["--single-transaction", "--exit-on-error", "--no-owner", "--no-acl", "--dbname=" + databaseName(address), "--", file];
    await run("pg_restore", args, address);
    // First of all a new store id. Phones see by it that they have to compare everything again, and dumps get new names, see dumpName.
    await saveSetting(db, "store", uuid());
    await runSteps(db); // the backup may be older than this release
    await firstStart(db); // and at once, before a phone hands back a screen of this release: that would never go live by itself
  } catch (e) {
    await moveBack(db);
    if (await hasTables(db)) await updateViews(db);
    throw new Error("The backup could not be put back. Everything is as it was before.", { cause: e });
  }
  // The data is back. Trouble from here on is told, but it is no reason to undo that.
  const keptPeople = await keepPeople(db).catch(e => {
    logProblem("The list of devices is the one from the backup", e);
    return false;
  });
  const lost = await countLost(db).catch(e => {
    logProblem("What was made since the backup could not be counted", e);
    return { fixes: 0, edits: 0 };
  });
  await prepareTools(db).catch(e => logProblem("The role for outside tools could not be set up", e));
  await writeLog(db, "Command line", "Put back a backup");
  await updateViews(db);
  return { before, peopleFromBackup: !keptPeople, lost, ...(await bringBackPhotos(parts)) };
}

/** Under a name of its own: it must not take the place of a nightly dump, because that may be the very file that is put back now. */
async function saveBefore(parts: BackupParts): Promise<string | null> {
  if (!(await hasTables(parts.db))) return null;
  const name = "before-restore-" + new Date().toISOString().replace(/[:.]/g, "-") + ".dump";
  try {
    return await makeDump(parts, name);
  } catch (e) {
    logProblem("What is here now could not be saved. The restore goes on", e); // a damaged database is a reason to restore
    return null;
  }
}

async function bringBackPhotos({ db, data, second }: BackupParts): Promise<Pick<Restored, "photosBack" | "photosMissing">> {
  const out = { photosBack: 0, photosMissing: 0 };
  makePhotoFolder(data);
  for (const { id, sha256, bytes } of await allPhotos(db)) {
    if (!UUID.test(id)) continue;
    if (await hasPhoto(data, id, bytes)) continue;
    const copy = second && (await getFile(second, "photos/" + id + ".jpg", bytes).catch(() => null));
    if (copy && fingerprint(copy) === sha256) {
      await writeSafely(photoFile(data, id), copy);
      out.photosBack++;
    } else out.photosMissing++;
  }
  return out;
}
