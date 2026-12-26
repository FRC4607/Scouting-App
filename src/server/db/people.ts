// Who may talk to the server: phones that joined with the team code, and admin devices that opened a personal link.
import type { Device, Hello, Me } from "../../shared/api.ts";
import { newId } from "../../shared/text.ts";
import { fingerprint, makeSecret, sameText } from "../signin.ts";
import type { Db, Sql } from "./open.ts";

/** cookie holds the id of the device and a secret. The database keeps only the fingerprint of the secret. */
interface Joined {
  me: Me;
  cookie: string;
}

const meOf = ({ id, name, admin, admin_until = null, installation }: { [column: string]: any }): Me =>
  ({ device: id, name, admin, adminUntil: admin_until, installation });
/** An admin device, or a shared tablet that has the rights for a while. */
const RIGHTS = `admin or coalesce(admin_until > now(), false) as admin,
  case when not admin and admin_until > now() then admin_until end as admin_until`;

export async function signedIn(db: Sql, id: string, secret: string): Promise<Me | null> {
  const [d] = await db.query(`select id, name, ${RIGHTS}, installation, token from app.devices
    where id = $1 and joined_at > now() - interval '400 days'`, [id]);
  return d?.token && sameText(d.token, fingerprint(secret)) ? meOf(d) : null;
}

/** Phones and the plan know a scout only by the first name, so two with the same one would watch the same robot. */
export async function isNameTaken(db: Sql, name: string, installation: string): Promise<boolean> {
  return (await db.query("select from app.devices where lower(name) = lower($1) and installation <> $2", [name, installation])).length > 0;
}

/** A phone that joins again keeps its place in the list. It stays an admin only when it could still prove that it is one. */
export async function join(db: Sql, name: string, installation: string, admin: boolean): Promise<Joined> {
  const secret = makeSecret();
  const [d] = await db.query(`
    insert into app.devices (id, name, admin, installation, token, joined_at, seen_at) values ($1, $2, $3, $4, $5, now(), now())
    on conflict (installation) do update
      set name = excluded.name, admin = excluded.admin, admin_until = null, token = excluded.token, joined_at = now(), seen_at = now()
    returning id, name, admin, installation`, [newId("d"), name, admin, installation, fingerprint(secret)]);
  return { me: meOf(d!), cookie: d!.id + "." + secret };
}

/** The secret part of a personal link. */
export async function makeInvite(db: Sql, name: string): Promise<string> {
  const id = newId("d"), secret = makeSecret();
  await db.query("delete from app.devices where joined_at is null and invite_ends < now()", []); // links nobody can use any more
  await db.query(`insert into app.devices (id, name, admin, invite, invite_ends)
    values ($1, $2, true, $3, now() + interval '3 days')`, [id, name, fingerprint(secret)]);
  return id + "." + secret;
}

/**
 * The link itself. The secret stands behind the #, because browsers never send that part to a server by themselves,
 * so it does not end up in the log of a proxy.
 */
export const inviteLink = async (db: Sql, publicUrl: string, name: string): Promise<string> =>
  publicUrl + "/open#" + (await makeInvite(db, name));

/**
 * Works once. Only the phone that opened it may ask again, in case the answer got lost. null when the link is used, too old or wrong.
 * "taken" when another device has this name already and nobody has said that this is fine.
 */
export async function openInvite(
  db: Db, invite: string, { installation, name }: Pick<Me, "installation" | "name">, isFine: boolean,
): Promise<Joined | "taken" | null> {
  const [id, given] = invite.split("."), secret = makeSecret();
  return db.tx(async tx => {
    const [link] = await tx.query("select invite, installation from app.devices where id = $1 and invite_ends > now() for update", [id]);
    if (!link?.invite || !sameText(link.invite, fingerprint(given ?? ""))) return null;
    if (link.installation && link.installation !== installation) return null;
    if (!isFine && (await isNameTaken(tx, name, installation))) return "taken";
    // The phone may have joined as a scout before. It has only one place in the list.
    await tx.query("delete from app.devices where installation = $1 and id <> $2", [installation, id]);
    const [d] = await tx.query(`
      update app.devices set name = $2, installation = $3, token = $4, joined_at = now(), seen_at = now(),
        admin = true -- also when this phone joined with the team code since it opened the link for the first time
      where id = $1 returning id, name, admin, installation`, [id, name, installation, fingerprint(secret)]);
    return { me: meOf(d!), cookie: d!.id + "." + secret };
  });
}

const MOST = 500; // things on one phone that the others hear of. A scout who has watched every match and all pits has half as many

/** What a phone said about itself at its last contact. */
export async function sawDevice(
  db: Sql, id: string, hello: Pick<Hello, "app" | "name" | "reports" | "begun">, waiting: number,
): Promise<void> {
  const begun = hello.begun.slice(0, MOST).map(one => ({ ...one, begun: true })); // room for these first, because no phone sends them by itself
  const holds = [...hello.reports.slice(0, MOST - begun.length), ...begun];
  await db.query("update app.devices set seen_at = now(), app = $2, name = $3, waiting = $4, holds = $5, unfinished = $6 where id = $1",
    [id, hello.app, hello.name, waiting, JSON.stringify(holds), hello.begun.length]);
}

/** Without what each phone holds: with thirty phones that would be most of a megabyte, every time somebody looks at Setup. */
export async function devices(db: Sql): Promise<Device[]> {
  return db.query<Device>(`
    select id, name, ${RIGHTS.replace("as admin_until", 'as "adminUntil"')}, app, seen_at as "seenAt", joined_at as "joinedAt", waiting, unfinished
    from app.devices order by admin desc, name, id`);
}

/**
 * Gives a shared tablet the rights of an admin for a while, or takes them back. Its name, or null when it is not there or is an admin
 * device anyway.
 */
export async function lendRights(db: Sql, id: string, hours: number): Promise<string | null> {
  const [lent] = await db.query(`
    update app.devices set admin_until = case when $2 > 0 then now() + make_interval(hours => $2) end
    where id = $1 and not admin and joined_at is not null returning name`, [id, hours]);
  return lent?.name ?? null;
}

/** Gives the name of the one that was taken away, or null when there was none. */
export async function removeDevice(db: Sql, id: string): Promise<string | null> {
  const [gone] = await db.query("delete from app.devices where id = $1 returning name", [id]);
  return gone?.name ?? null;
}
