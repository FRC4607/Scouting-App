// The files that pg_dump makes: what they are called, where they lie, and how many are kept.
// At the end stands how the programs of PostgreSQL are called that save a database into a file and put it back.
import { spawn } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readSync, rmSync } from "node:fs";
import { rename } from "node:fs/promises";
import { join } from "node:path";
import { clearHalves, halfOf } from "../files.ts";

export const dumpFolder = (data: string) => join(data, "backups");

/**
 * One for each day and store. Every restore changes the store, and a new machine has its own. So a server that has just gone back to an
 * older state, or that is still empty, can never put its dump in the place of the last good one, neither here nor on the second machine.
 */
export const dumpName = (at: string, store: string) => "scouting-" + at.slice(0, 10) + "-" + store.slice(0, 8) + ".dump";
const DAILY = /^scouting-\d{4}-\d\d-\d\d-[0-9a-f]{8}\.dump$/, KEEP = 14;

export interface DumpParts {
  address: string; // of the database
  data: string;
  run: Run;
}

/** Gives the path of the file. A dump that was there under the same name is replaced, but only by one that is whole. */
export async function makeDump({ address, data, run }: DumpParts, name: string, stop?: AbortSignal): Promise<string> {
  const file = join(dumpFolder(data), name), half = halfOf(file);
  mkdirSync(dumpFolder(data), { recursive: true });
  try {
    await run("pg_dump", ["--format=custom", "--schema=app", "--no-owner", "--no-acl", "--file=" + half], address, stop);
    if (!isDump(half)) throw new Error("The dump is empty or damaged");
    await rename(half, file);
  } catch (e) {
    rmSync(half, { force: true });
    throw e;
  }
  return file;
}

/** Every dump in this format starts with the same five letters. Reads only those bytes so huge dumps never fill RAM. */
export function isDump(file: string): boolean {
  if (!existsSync(file)) return false;
  const fd = openSync(file, "r");
  try {
    const head = Buffer.alloc(5);
    return readSync(fd, head, 0, 5, 0) === 5 && head.toString("latin1") === "PGDMP";
  } finally {
    closeSync(fd);
  }
}

/** Keeps the last daily ones, and all files with other names. */
export function clearOldDumps(data: string): void {
  const daily = readdirSync(dumpFolder(data)).filter(name => DAILY.test(name)).sort();
  for (const old of daily.slice(0, -KEEP)) rmSync(join(dumpFolder(data), old), { force: true });
  clearHalves(dumpFolder(data));
}

/* ---------- pg_dump and pg_restore ---------- */

/** Runs one of them on the database at this address. A parameter wherever it is needed, so that something else can stand in for them. */
export type Run = (program: "pg_dump" | "pg_restore", args: string[], address: string, stop?: AbortSignal) => Promise<void>;

export const runProgram: Run = (program, args, address, stop) =>
  new Promise((done, fail) => {
    const child = spawn(program, args, { env: environmentFor(address), signal: stop, stdio: ["ignore", "ignore", "pipe"] });
    let said = "";
    child.stderr!.on("data", (text: Buffer) => { said = (said + text).slice(-2000); });
    child.on("error", fail); // also when it is not installed
    child.on("close", code => {
      if (code === 0) done();
      else fail(new Error(program + " ended with " + code + ". " + said));
    });
  });

/** The password goes this way, because everybody on the machine can see the arguments of a program. No other secret of ours goes along. */
function environmentFor(address: string): NodeJS.ProcessEnv {
  const { hostname, port, username, password, searchParams } = new URL(address), sslmode = searchParams.get("sslmode");
  return {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot, // Windows cannot open a connection without it
    PGHOST: hostname.replace(/^\[|\]$/g, ""),
    PGPORT: port || "5432",
    PGUSER: decodeURIComponent(username),
    PGPASSWORD: decodeURIComponent(password),
    PGDATABASE: databaseName(address),
    PGCONNECT_TIMEOUT: "15",
    ...(sslmode && { PGSSLMODE: sslmode }),
  };
}

export const databaseName = (address: string) => decodeURIComponent(new URL(address).pathname.slice(1));
