// What the server knows about each picture: which report and question it belongs to, its fingerprint, and whether it is copied.
import type { Sql } from "./open.ts";

export interface PhotoRow {
  id: string;
  installation: string;
  sha256: string;
  bytes: number;
  received_at: string;
}
const PHOTO = "id, installation, sha256, bytes, received_at";

export async function photosById(db: Sql, ids: string[]): Promise<PhotoRow[]> {
  return db.query<PhotoRow>("select " + PHOTO + " from app.photos where id = any($1::text[])", [ids]);
}

/** In the last three days, as long as an event. The same tablet takes the photos of the next one too, maybe a week later. */
export async function countPhotos(db: Sql, installation: string): Promise<number> {
  const sql = "select count(*) as n from app.photos where installation = $1 and received_at > now() - interval '3 days'";
  return (await db.query(sql, [installation]))[0]!.n;
}

/** Call it only when the file is safe on disk. A new file has to be copied to the second machine again. */
export async function keepPhoto(db: Sql, photo: Omit<PhotoRow, "received_at"> & { report: string; question: string }): Promise<void> {
  await db.query(`insert into app.photos (id, report, question, installation, sha256, bytes) values ($1, $2, $3, $4, $5, $6)
    on conflict (id) do update set sha256 = excluded.sha256, bytes = excluded.bytes, received_at = now(), copied_at = null`,
    [photo.id, photo.report, photo.question, photo.installation, photo.sha256, photo.bytes]);
}

export async function photosToCopy(db: Sql): Promise<PhotoRow[]> {
  return db.query<PhotoRow>("select " + PHOTO + " from app.photos where copied_at is null order by received_at");
}

/** For another second machine, which has none of them yet. */
export async function copyAllAgain(db: Sql): Promise<void> {
  await db.query("update app.photos set copied_at = null where copied_at is not null", []);
}

/** Only when it is still the same picture: a phone may have sent another one while this one was on its way. */
export async function photoCopied(db: Sql, { id, sha256 }: PhotoRow): Promise<void> {
  await db.query("update app.photos set copied_at = now() where id = $1 and sha256 = $2", [id, sha256]);
}

export async function allPhotos(db: Sql): Promise<PhotoRow[]> {
  return db.query<PhotoRow>("select " + PHOTO + " from app.photos order by id");
}
