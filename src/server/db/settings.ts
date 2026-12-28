// Small things the server remembers, and the log of who changed what.
import type { Seat } from "../../shared/types.ts";
import { logProblem } from "../errors.ts";
import type { Sql } from "./open.ts";

export interface BackupState {
  at: string | null; // when the last dump was made
  copiedAt: string | null; // time of the last dump that the second machine has, with every photo
  triedAt: string | null;
  place: string | null; // address of the second machine that has the photos
  problem: string | null;
}

export const DEFAULT_TEAM = "4607";

interface Settings {
  step: number; // how many of the steps in steps.ts this database has seen
  store: string; // random; a restored backup gets a new one, so phones know they have to compare again
  development: boolean; // this database was made by --dev
  started: boolean; // the first forms are published
  sealKey: string; // makes the seal of every version, see sealOf. It is in every backup, because phones bring back what came after it
  teamCode: string; // the one secret admins must be able to read
  ourTeam: string; // team number for Match Planner, e.g. "4607"
  event: string; // key of the active event
  changedAt: string; // when an admin has changed something that phones download, apart from a publish and an event that was loaded or typed
  checkedAt: string; // when somebody has last seen that the database takes changes
  seats: Partial<Record<Seat, string>>;
  exportKey: string; // fingerprint of the key in links to the tables
  toolsMayEnter: boolean; // the role for outside tools has a password
  toolsProblem: string; // why outside tools cannot sign in
  backup: BackupState;
}

export async function setting<K extends keyof Settings>(db: Sql, key: K): Promise<Settings[K] | null> {
  const [row] = await db.query("select value from app.settings where key = $1", [key]);
  return row?.value ?? null;
}

export async function saveSetting<K extends keyof Settings>(db: Sql, key: K, value: Settings[K] | null): Promise<void> {
  await db.query(`insert into app.settings (key, value) values ($1, $2)
    on conflict (key) do update set value = excluded.value`, [key, JSON.stringify(value)]);
}

/** Setup says which devices were not heard of since. */
export const noteChange = (db: Sql): Promise<void> => saveSetting(db, "changedAt", new Date().toISOString());

/** Reading goes on when the disk is full, so only trying tells. */
export async function canStore(db: Sql): Promise<boolean> {
  try {
    await saveSetting(db, "checkedAt", new Date().toISOString());
    return true;
  } catch (e) {
    logProblem("The database takes no changes", e);
    return false;
  }
}

/** One line for each thing somebody may ask about later. */
export async function writeLog(db: Sql, who: string, what: string): Promise<void> {
  await db.query("insert into app.log (who, what) values ($1, $2)", [who, what]);
}
