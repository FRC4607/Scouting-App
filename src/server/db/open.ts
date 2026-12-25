// Opens the database. A real server runs PostgreSQL; development and tests run the same PostgreSQL inside this process (PGlite).
// Everything else sees one small interface and never knows which of the two it talks to.
// The locks for work that has to take turns stand at the end.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import pg from "pg";
import { logProblem } from "../errors.ts";

type Row = Record<string, any>;

export interface Sql {
  /** Without params, sql may hold several commands. The rows of the last one come back. */
  query<R extends object = Row>(sql: string, params?: unknown[]): Promise<R[]>;
}

export interface Db extends Sql {
  /**
   * All of work happens, or nothing of it. Use only the tx that work is given:
   * PGlite has a single connection, so asking db in there would wait forever.
   */
  tx<T>(work: (tx: Sql) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/* Both databases answer in text. These make the same values of it: numbers, and times as ISO text. */
type Parser = (text: string) => unknown;
const isoTime: Parser = text => new Date(text.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();
const parsers: Record<number, Parser> = {
  20: Number, // bigint
  1700: Number, // numeric
  1082: String, // date, stays "2027-02-20"
  1184: isoTime, // timestamp with time zone
};

const parserFor = (type: number, format: "text"): Parser => parsers[type] ?? pg.types.getTypeParser(type, format);

export function openServer(url: string, name = "scouting"): Db {
  const pool = new pg.Pool({
    connectionString: url,
    application_name: name,
    max: 10,
    connectionTimeoutMillis: 10_000,
    // A phone that vanished in the middle must not hold a lock every other upload waits for.
    statement_timeout: 30_000,
    idle_in_transaction_session_timeout: 30_000,
    types: { getTypeParser: parserFor as typeof pg.types.getTypeParser },
  });
  pool.on("error", e => logProblem("The database closed a connection", e)); // without this the whole server would stop

  const on = (runner: pg.Pool | pg.PoolClient): Sql => ({
    async query(sql, params) {
      const result = (await runner.query(sql, params)) as pg.QueryResult | pg.QueryResult[];
      return (Array.isArray(result) ? result.at(-1)! : result).rows;
    },
  });

  return {
    ...on(pool),
    async tx(work) {
      const client = await pool.connect();
      let broken: Error | undefined;
      const lost = (e: Error) => { broken = e; };
      client.on("error", lost);
      try {
        await client.query("begin");
        const out = await work(on(client));
        const { command } = await client.query("commit");
        // PostgreSQL answers a commit after a failed command with a quiet rollback. Nobody may take that for "stored".
        if (command !== "COMMIT") throw new Error("The database undid the transaction");
        return out;
      } catch (e) {
        await client.query("rollback").catch(lost);
        throw e;
      } finally {
        client.off("error", lost);
        client.release(broken); // a broken connection does not go back to the others
      }
    },
    close: () => pool.end(),
  };
}

export const isReachable = (db: Sql): Promise<boolean> => db.query("select 1").then(() => true, () => false);

/** After the power came back, this server can be faster than its database. */
export async function waitUntilReady(db: Db, seconds = 60): Promise<void> {
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const trouble = await db.query("select 1").then(() => null, e => e as Error & { code?: string });
    if (!trouble) return;
    if (trouble.code?.startsWith("28")) throw new Error("The database does not accept the user or the password in DATABASE_URL.");
    if (trouble.code === "3D000") throw new Error("The database named in DATABASE_URL does not exist.");
    if (Date.now() > until)
      throw new Error("The database does not answer. Check that it runs and that DATABASE_URL is right.", { cause: trouble });
    await new Promise(done => setTimeout(done, 1000));
  }
}

/** folder null keeps everything in memory, for tests. */
export async function openEmbedded(folder: string | null): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite"); // a development package: production does not have it
  const unlock = folder ? lockFolder(folder) : () => {};
  const lite = await PGlite.create({ ...(folder && { dataDir: folder }), parsers });

  const on = (runner: Pick<typeof lite, "query" | "exec">): Sql => ({
    async query<R extends object>(sql: string, params?: unknown[]) {
      const result = params ? await runner.query<R>(sql, params) : (await runner.exec(sql)).at(-1);
      return (result?.rows ?? []) as R[];
    },
  });

  return {
    ...on(lite),
    tx: work => lite.transaction(t => work(on(t))),
    async close() {
      await lite.close();
      unlock();
    },
  };
}

/** Two processes writing into one PGlite folder would destroy it. */
function lockFolder(folder: string): () => void {
  const file = folder + ".lock", owner = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0;
  if (owner && isRunning(owner))
    throw new Error("Process " + owner + " has the development database open. Stop it first, or delete " + file + " if it is long gone.");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, String(process.pid));
  return () => rmSync(file, { force: true });
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 only asks
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

/* ---------- locks that stand for a piece of work and not for a row ---------- */

/* Any numbers, but always the same ones: two servers that start together must mean the same thing. */
const WORK = {
  steps: 20270309, // building the tables
  views: 20270310, // changing the tables for outside tools
  versions: 20270311, // bringing back a version that was lost
};

/** Whoever takes it holds it until the transaction ends. */
export async function lock(tx: Sql, work: keyof typeof WORK): Promise<void> {
  await tx.query("select pg_advisory_xact_lock($1)", [WORK[work]]);
}

/**
 * Many can hold this one together, but nobody can hold the full lock meanwhile.
 * Take it before anything else in a transaction. Otherwise two of them can end up waiting for each other.
 */
export async function shareLock(tx: Sql, work: keyof typeof WORK): Promise<void> {
  await tx.query("select pg_advisory_xact_lock_shared($1)", [WORK[work]]);
}

/** True when another program holds a table that has to be changed. PostgreSQL calls this lock_not_available. */
export const isBusy = (e: unknown): boolean => (e as { code?: string }).code === "55P03";
