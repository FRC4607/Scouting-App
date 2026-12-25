// For the tests of backup and restore: a server with a second machine for its copies. Two things stand in for the real ones here:
// a small WebDAV server for the second machine, and something that saves rows for pg_dump and pg_restore,
// which are not installed on every machine that runs these tests.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { uuid } from "../../src/shared/text.ts";
import { runBackup, type BackupParts } from "../../src/server/backup/backup.ts";
import { dumpFolder, dumpName, type Run } from "../../src/server/backup/dumps.ts";
import type { SecondMachine } from "../../src/server/backup/webdav.ts";
import type { Db } from "../../src/server/db/open.ts";
import { setting } from "../../src/server/db/settings.ts";
import { STEPS } from "../../src/server/db/steps.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { jpeg, makeApp, type Phone, type TestApp } from "./app.ts";
import { onBoth } from "./db.ts";
import { listen } from "./ports.ts";

interface World extends TestApp {
  scout: Phone;
  boss: Phone;
  second: Awaited<ReturnType<typeof secondMachine>>;
  parts: BackupParts;
}

export function onBothWithBackup(name: string, run: (world: World) => Promise<void>): void {
  onBoth(name, async db => {
    const second = await secondMachine();
    try {
      const app = await makeApp(db);
      const parts = { db, data: app.data, address: "postgres://u:p@localhost/scouting", second: second.place, run: standIn(db) };
      await run({ ...app, scout: await app.phone(), boss: await app.admin(), second, parts });
    } finally {
      await second.close();
    }
  });
}

export async function sendPhoto(scout: Phone, id = uuid(), bytes = jpeg()) {
  const place = { "x-report": uuid(), "x-question": "q_1", "x-sha256": fingerprint(bytes) };
  assert.equal((await scout.raw("PUT", "/api/photos/" + id, bytes, place)).status, 200);
  return { id, bytes };
}

/** A backup without any problem. Gives the file of the dump. */
export async function goodBackup(parts: BackupParts): Promise<string> {
  const { at, problem } = await runBackup(parts);
  assert.equal(problem, null);
  return join(dumpFolder(parts.data), dumpName(at!, (await setting(parts.db, "store"))!));
}

/* ---------- the second machine ---------- */

export type Mood = "good" | "down" | "full" | "lies" | "cuts" | "sign-in page" | "moved";

/** Keeps everything in memory and can misbehave in the ways real ones do. */
export async function secondMachine() {
  const files = new Map<string, Buffer>(), folders = new Set<string>(), asked: string[] = [], state = { mood: "good" as Mood, refuses: "" };
  const { base, close } = await listen(async (ask, answer) => {
    const path = ask.url!.replace("/dav/", ""), parts: Buffer[] = [];
    for await (const part of ask) parts.push(part as Buffer);
    const body = Buffer.concat(parts), end = (status: number, headers = {}) => void answer.writeHead(status, headers).end();
    asked.push(ask.method + " " + path);
    if (state.mood === "down") return void ask.socket.destroy();
    if (state.mood === "sign-in page") return void answer.writeHead(200, { "content-type": "text/html" }).end("<h1>Sign in</h1>");
    if (state.mood === "moved") return end(302, { location: "https://example.org/" });
    if (ask.headers.authorization !== "Basic " + Buffer.from("backup:pa:ß").toString("base64")) return end(401);
    if (ask.method === "MKCOL") return end(folders.has(path) ? 405 : (folders.add(path), 201));
    if (ask.method === "PUT") {
      if (!folders.has(path.split("/")[0]!)) return end(409);
      if (state.mood === "full" || path === state.refuses) return end(507);
      if (state.mood !== "lies") files.set(path, state.mood === "cuts" ? body.subarray(0, body.length / 2) : body);
      return end(201);
    }
    const file = files.get(path);
    if (!file) return end(404);
    answer.writeHead(200, { "content-length": file.length }).end(ask.method === "HEAD" ? undefined : file);
  });
  const place: SecondMachine = { url: base + "/dav", user: "backup", password: "pa:ß" };
  return { place, files, asked, state, close };
}

/* ---------- pg_dump and pg_restore ---------- */

const TABLES = [
  "settings", "log", "designs", "design_versions", "draft_edits", "columns", "events", "reports", "fixes", "photos", "devices", "set_aside",
];
const COUNTED = { log: "id", draft_edits: "id", fixes: "place", set_aside: "id" };

/** Writes all rows of schema app into a file and builds the schema again from it, all or nothing, like the real ones do. */
export const standIn = (db: Db): Run => async (program, args) => {
  if (program === "pg_dump") {
    const rows: Record<string, unknown> = {};
    for (const table of TABLES) {
      const [all] = await db.query("select coalesce(json_agg(t::text), '[]') as rows from app." + table + " t"); // as PostgreSQL writes a row
      rows[table] = all!.rows;
    }
    return writeFileSync(args.find(a => a.startsWith("--file="))!.slice(7), "PGDMP" + JSON.stringify(rows));
  }
  const rows = JSON.parse(readFileSync(args.at(-1)!, "utf8").slice(5)) as Record<string, unknown>;
  await db.tx(async tx => {
    for (const sql of STEPS) await tx.query(sql);
    for (const table of TABLES) await tx.query(
      `insert into app.${table} overriding system value select (row::app.${table}).* from json_array_elements_text($1::json) row`,
      [JSON.stringify(rows[table])],
    );
    for (const [table, column] of Object.entries(COUNTED)) // or the next row would get a number that is taken
      await tx.query(`select setval(pg_get_serial_sequence('app.${table}', '${column}'), coalesce(max(${column}), 0) + 1) from app.${table}`);
  });
};
