// A fresh, empty database for every test: PGlite always, and a real PostgreSQL as well when TEST_DATABASE_URL is set.
// Starting either of them takes a second, so the tests of one file share one and empty it each time.
import { randomBytes } from "node:crypto";
import { after, test } from "node:test";
import pg from "pg";
import { openEmbedded, openServer, type Db } from "../../src/server/db/open.ts";
import { runSteps } from "../../src/server/db/steps.ts";

const server = process.env.TEST_DATABASE_URL;
const name = (process.env.TEST_DATABASE_PREFIX ?? "scouting_test_") + randomBytes(5).toString("hex"); // the prefix shows whose it is
const url = server ? Object.assign(new URL(server), { pathname: "/" + name }).href : "";

let embedded: Promise<Db> | null = null, real: Promise<Db> | null = null;

/** Making and dropping a database can take long on a busy server, so this connection has none of the limits of ours. */
async function outside(sql: string): Promise<void> {
  const client = new pg.Client({ connectionString: server });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function createReal(): Promise<Db> {
  await outside("create database " + name);
  return openServer(url);
}

after(async () => {
  await (await embedded)?.close();
  if (!real) return;
  await (await real).close();
  await outside("drop database " + name + " with (force)");
});

async function empty(db: Db): Promise<Db> {
  await db.query("drop schema if exists app, app_before_restore cascade; drop schema public cascade; create schema public");
  await runSteps(db);
  return db;
}

/** The usual kind of test: it must hold on both databases. */
export function onBoth(what: string, run: (db: Db) => Promise<void>): void {
  test(what, async () => run(await empty(await (embedded ??= openEmbedded(null)))));
  if (server) test(what + " (real server)", async () => run(await empty(await (real ??= createReal()))));
}

/** For a file that runs a whole server: a real PostgreSQL when there is one, else PGlite. Whoever takes it drops it. */
export async function wholeDatabase(): Promise<{ db: Db; drop(): Promise<void> }> {
  if (!server) {
    const db = await openEmbedded(null);
    return { db, drop: () => db.close() };
  }
  const db = await createReal();
  return {
    db,
    async drop() {
      await db.close();
      await outside("drop database " + name + " with (force)");
    },
  };
}

/** For what needs several connections at once. PGlite has only one. */
export function onServer(what: string, run: (db: Db, url: string) => Promise<void>): void {
  test(what, { skip: !server && "needs TEST_DATABASE_URL" }, async () => run(await empty(await (real ??= createReal())), url));
}
