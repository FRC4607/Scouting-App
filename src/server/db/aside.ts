// Uploads the server could not take as they were. They are kept byte for byte until a person has looked at them.
import type { Status } from "../../shared/api.ts";
import { clean } from "../../shared/text.ts";
import type { Sql } from "./open.ts";

interface Aside {
  what: "report" | "version";
  key: string; // the id it was sent under
  hash: string;
  raw: Uint8Array;
  why: string;
  installation: string; // of the phone that sent it
}

/** The same one again from the same phone changes nothing. Gives the sentence for the receipt. */
export async function setAside(db: Sql, { what, key, hash, raw, why, installation }: Aside): Promise<string> {
  const reason = clean(why).slice(0, 300); // it can name a part of the upload, so it can hold anything
  await db.query(`insert into app.set_aside (what, key, hash, raw, why, installation) values ($1, $2, $3, $4, $5, $6)
    on conflict do nothing`, [what, key, hash, raw, reason, installation]);
  return reason + " An admin has to look at it.";
}

/** So many bytes of one phone are here already. */
export async function sizeAside(db: Sql, installation: string): Promise<number> {
  return (await db.query("select coalesce(sum(octet_length(raw)), 0) as bytes from app.set_aside where installation = $1", [installation]))[0]!.bytes;
}

/** What nobody has looked at yet, for the Setup screen. When many phones sent the same thing, it is there once. */
export async function asideList(db: Sql): Promise<Status["aside"]> {
  const rows = await db.query(`
    select s.id, s.what, s.why, s.at, d.name from app.set_aside s
    left join app.devices d on d.installation = s.installation
    where s.looked_at is null
      and not exists (select from app.set_aside x where (x.what, x.key, x.hash) = (s.what, s.key, s.hash) and x.id < s.id)
    order by s.id desc limit 100`);
  return rows.map(({ id, what, why, at, name }) => {
    const thing = what === "report" ? "A report" : "A form";
    return { id, what: thing + " from " + (name ?? "a phone that is gone"), why, at };
  });
}

/** Somebody has looked at all of them up to this one. */
export async function lookedAside(db: Sql, upTo: number): Promise<void> {
  await db.query("update app.set_aside set looked_at = now() where id <= $1 and looked_at is null", [upTo]);
}

/** One of them, exactly as it was sent. */
export async function asideUpload(db: Sql, id: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const [row] = await db.query("select raw from app.set_aside where id = $1", [id]);
  return row ? new Uint8Array(row.raw) : null;
}
