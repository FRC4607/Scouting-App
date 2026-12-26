// Files that must never be there in half: photos and dumps. They are written beside their place, flushed to disk,
// and only then get their name. Photos lie in one folder, named by their id. The database only knows their fingerprints.
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { open, readFile, rename, rm, stat, statfs } from "node:fs/promises";
import { dirname, join } from "node:path";

/** What a file is called until it is whole. The random part keeps two writers of the same file apart. */
export const halfOf = (file: string) => file + "." + randomBytes(6).toString("hex") + ".part";

/** So a file with the right name is always whole, also when the power goes off in the middle. */
export async function writeSafely(file: string, bytes: Uint8Array): Promise<void> {
  const half = halfOf(file);
  try {
    const handle = await open(half, "wx");
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(half, file);
  } catch (e) {
    await rm(half, { force: true });
    throw e;
  }
  await syncFolder(dirname(file));
}

/** Linux keeps the new name safe only when the folder is flushed too. Windows cannot do this and does not need it. */
async function syncFolder(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(folder, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Takes away halves that a crash left behind. Young ones stay, because a new release is tried beside the one that is running. */
export function clearHalves(folder: string): void {
  const anHourAgo = Date.now() - 60 * 60 * 1000;
  for (const half of readdirSync(folder).filter(name => name.endsWith(".part")).map(name => join(folder, name))) {
    const written = statSync(half, { throwIfNoEntry: false })?.mtimeMs; // it can have got its name in this moment
    if (written !== undefined && written < anHourAgo) rmSync(half, { force: true });
  }
}

/* ---------- photos ---------- */

export const photoFolder = (data: string) => join(data, "photos");
export const photoFile = (data: string, id: string) => join(photoFolder(data), id + ".jpg");

/** At the start, before any upload. */
export function makePhotoFolder(data: string): void {
  mkdirSync(photoFolder(data), { recursive: true });
  clearHalves(photoFolder(data));
}

/** Free bytes where they lie, in steps of 100 MB, so that Setup is not told something new every time. null when the server cannot tell. */
export const roomIn = (data: string): Promise<number | null> =>
  statfs(data).then(({ bavail, bsize }) => Math.floor(bavail * bsize / 1e8) * 1e8, () => null);

/** Is the file there, and is it whole? Its size is enough for a quick look, because writeSafely never leaves half a file. */
export const hasPhoto = async (data: string, id: string, bytes: number): Promise<boolean> =>
  (await stat(photoFile(data, id)).catch(() => null))?.size === bytes;

export async function readPhoto(data: string, id: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return new Uint8Array(await readFile(photoFile(data, id)));
  } catch {
    return null;
  }
}

const writing = new Map<string, Promise<unknown>>();
/**
 * One after the other for the same photo. A phone can send one twice at the same moment, and then the second has to find
 * what the first has written. Windows does not even let two of them give a file the same name.
 */
export async function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
  const mine = (writing.get(id) ?? Promise.resolve()).then(work, work);
  writing.set(id, mine);
  try {
    return await mine;
  } finally {
    if (writing.get(id) === mine) writing.delete(id);
  }
}
