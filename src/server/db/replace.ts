// Makes room for a backup that is put back, and undoes that when it goes wrong.
import { isBusy, type Db, type Sql } from "./open.ts";

const BEFORE = "app_before_restore"; // what was there before; kept until the next restore

async function exists(tx: Sql, schema: string): Promise<boolean> {
  return (await tx.query("select to_regnamespace($1) is not null as is_there", [schema]))[0]!.is_there;
}

/** The tables for outside tools hang on the old data, so they go. They are made again from the backup. */
export async function moveAside(db: Db): Promise<void> {
  await db.tx(async tx => {
    if (!(await exists(tx, "app"))) return; // a new machine, or a restore that was interrupted
    await tx.query("set local lock_timeout = '10s'");
    const forms = await tx.query("select slug from app.designs where kind = 'form'");
    for (const { slug } of forms) await tx.query('drop view if exists public."' + slug + '_reports" cascade');
    await tx.query("drop schema if exists " + BEFORE + " cascade; alter schema app rename to " + BEFORE);
  }).catch(e => {
    throw isBusy(e) ? new Error("Another program is reading the tables right now. Close it and try again.") : e;
  });
}

export async function moveBack(db: Db): Promise<void> {
  await db.tx(async tx => {
    await tx.query("drop schema if exists app cascade");
    if (!(await exists(tx, BEFORE))) return;
    await tx.query("alter schema " + BEFORE + " rename to app; update app.designs set view_made = null");
  });
}

const PEOPLE = "id, name, admin, installation, token, invite, invite_ends, joined_at, seen_at, app, waiting, holds";
const DOORS = "('teamCode', 'exportKey', 'toolsMayEnter')";

/**
 * Who may come in is not a matter of the backup. A phone that was removed since must stay out, a personal link must not work a second
 * time, and whoever joined since need not join again. So all of this stays as it was a moment ago. Only a new machine has nothing better
 * than the list in the backup, and there nobody knows which links were used since, so they go. Gives false for a new machine.
 */
export async function keepPeople(db: Db): Promise<boolean> {
  return db.tx(async tx => {
    // The ids of the forms are random. The same ones mean that it is the same server, only later.
    const inBoth = "select from app.designs join " + BEFORE + ".designs using (id) limit 1";
    const isSame = (await exists(tx, BEFORE)) && (await tx.query(inBoth)).length > 0;
    if (isSame) await tx.query(`
      delete from app.devices;
      insert into app.devices (${PEOPLE}) select ${PEOPLE} from ${BEFORE}.devices;
      delete from app.settings where key in ${DOORS};
      insert into app.settings (key, value) select key, value from ${BEFORE}.settings where key in ${DOORS}`);
    else await tx.query("delete from app.devices where joined_at is null");
    return isSame;
  });
}

/** True when a restore stopped halfway, for example because the power went off. A server that starts now would begin with nothing. */
export const isHalfRestored = async (tx: Sql): Promise<boolean> => !(await exists(tx, "app")) && (await exists(tx, BEFORE));
