// Every night, and soon after a publish: a dump of the database, and a copy of it and of all new photos on a second machine.
// Phones keep their own copies until the second machine has everything, so this must never say "done" too early.
import { readFileSync, rmSync } from "node:fs";
import { basename } from "node:path";
import { count } from "../../shared/text.ts";
import { lastPublish } from "../db/designs.ts";
import type { Db } from "../db/open.ts";
import { copyAllAgain, photoCopied, photosById, photosToCopy, type PhotoRow } from "../db/photos.ts";
import { saveSetting, setting, type BackupState } from "../db/settings.ts";
import { logProblem } from "../errors.ts";
import { inTurn, photoFile, readPhoto } from "../files.ts";
import { fingerprint } from "../signin.ts";
import { clearOldDumps, dumpName, makeDump, type DumpParts } from "./dumps.ts";
import { makeFolder, putFile, type SecondMachine } from "./webdav.ts";

export interface BackupParts extends DumpParts {
  db: Db;
  second: SecondMachine | null;
}

const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR;

/* ---------- when ---------- */

/** What is known about the last one. A time that is still to come is from a day when the clock was wrong, so it proves nothing. */
async function lastBackup(db: Db, now: Date): Promise<BackupState> {
  const saved = await setting(db, "backup");
  const past = (time: string | null | undefined) => (time && Date.parse(time) <= now.getTime() ? time : null);
  return {
    at: past(saved?.at),
    copiedAt: past(saved?.copiedAt),
    triedAt: past(saved?.triedAt),
    place: saved?.place ?? null,
    problem: saved?.problem ?? null,
  };
}

/** Every night at 3 and after a publish, but never twice within an hour, also when the last try failed. */
export function isDue(state: BackupState, published: string | null, hasSecond: boolean, now: Date): boolean {
  if (state.triedAt && now.getTime() - Date.parse(state.triedAt) < HOUR) return false;
  const done = hasSecond ? state.copiedAt : state.at;
  if (!done) return true;
  const three = new Date(now);
  three.setHours(3, 0, 0, 0);
  if (three > now) three.setDate(three.getDate() - 1);
  return Date.parse(done) < three.getTime() || (published !== null && published > done);
}

/** Called every minute. */
export async function backupWhenDue(parts: BackupParts, stop?: AbortSignal): Promise<void> {
  const now = new Date(), state = await lastBackup(parts.db, now), published = await lastPublish(parts.db);
  if (isDue(state, published, parts.second !== null, now)) await runBackup(parts, stop);
}

/* ---------- what ---------- */

/** What stops a backup, in a sentence for the Setup screen. The details are its cause and belong in the log of the server. */
class Problem extends Error {}

export async function runBackup(parts: BackupParts, stop?: AbortSignal): Promise<BackupState> {
  const { db, second } = parts, now = new Date(), at = now.toISOString(); // before the dump begins, because later work is not in it
  const before = await lastBackup(db, now), state: BackupState = { ...before, triedAt: at };
  if (second && second.url !== state.place) { // another one than last time, so it has none of the photos yet
    await copyAllAgain(db);
    state.place = second.url;
    state.copiedAt = null;
  }
  await saveSetting(db, "backup", state);
  try {
    const dump = await saveDatabase(parts, at, stop);
    clearOldDumps(parts.data);
    state.at = at;
    await copyToSecond(parts, dump, stop);
    state.copiedAt = at;
    state.problem = null;
  } catch (e) {
    if (stop?.aborted) { // the server ends, most likely for a new release. Nothing is wrong then, and the next one begins again at once
      await saveSetting(db, "backup", before);
      return before;
    }
    const problem = e instanceof Problem ? e : new Problem("The backup stopped. The log of the server says why.", { cause: e });
    logProblem("The backup is not complete", problem.cause ?? problem.message);
    state.problem = problem.message;
  }
  await saveSetting(db, "backup", state);
  return state;
}

/** Gives the path of the file. */
async function saveDatabase(parts: BackupParts, at: string, stop?: AbortSignal): Promise<string> {
  const name = dumpName(at, (await setting(parts.db, "store"))!);
  return makeDump(parts, name, stop).catch((e: NodeJS.ErrnoException) => {
    throw new Problem(e.code === "ENOENT" ? "The program pg_dump is not installed on the server, so nothing is saved."
      : "The database could not be saved. The log of the server says why.", { cause: e });
  });
}

/** Comes back only when the second machine has everything. */
async function copyToSecond({ db, data, second }: BackupParts, dump: string, stop?: AbortSignal): Promise<void> {
  if (!second) throw new Problem("There is no second machine for copies, so phones never clear old photos. Set BACKUP_URL on the server.");
  const send = (path: string, bytes: Uint8Array<ArrayBuffer>) => reached(putFile(second, path, bytes, stop));
  for (const folder of ["backups", "photos"]) await reached(makeFolder(second, folder));

  let refused = await send("backups/" + basename(dump), new Uint8Array(readFileSync(dump))), missing = 0;
  if (!refused)
    for (const photo of await photosToCopy(db)) {
      const bytes = await wholePhoto(db, data, photo);
      if (!bytes) {
        missing += isRecent(photo) ? 1 : 0;
        continue;
      }
      const answer = await send("photos/" + photo.id + ".jpg", bytes);
      if (answer) refused = answer; // the others can still be copied
      else await photoCopied(db, photo);
    }
  if (refused) throw new Problem("The second machine did not take the copy. It answered " + refused + ".");
  if (missing)
    throw new Problem(count(missing, "photo is", "photos are") + " missing on this server. "
      + "Open the app on the phones that took them, and they are sent again.");
}

async function reached<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (e) {
    throw new Problem("The second machine cannot be reached. Phones keep their copies until it has everything.", { cause: e });
  }
}

/** After a month no phone has the photo any more, and one that is lost must not keep the backup open for ever. */
const isRecent = (photo: PhotoRow) => Date.parse(photo.received_at) > Date.now() - 30 * DAY;

/** null when the file is gone or damaged. Re-checks the database inside inTurn so a newly replaced photo is never deleted. */
async function wholePhoto(db: Db, data: string, { id, sha256 }: PhotoRow): Promise<Uint8Array<ArrayBuffer> | null> {
  return inTurn(id, async () => {
    const bytes = await readPhoto(data, id);
    if (!bytes || fingerprint(bytes) === sha256) return bytes;
    const [latest] = await photosById(db, [id]);
    if (latest && latest.sha256 !== sha256) return null; // replaced while backup was running; next backup will copy the new one
    rmSync(photoFile(data, id), { force: true });
    return null;
  });
}
