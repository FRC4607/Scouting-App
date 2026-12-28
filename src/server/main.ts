// Starts everything in one process: the app, the API, the photos and the timers.
// "node src/server/main.ts" runs what was built, "node src/server/main.ts --dev" is for changing it.
import { existsSync, readFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { join } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { backupWhenDue } from "./backup/backup.ts";
import { runProgram, type Run } from "./backup/dumps.ts";
import { readConfig, readEnvironment, type Config } from "./config.ts";
import type { Db } from "./db/open.ts";
import { inviteLink } from "./db/people.ts";
import { updateViews } from "./db/views.ts";
import { isSentence, logProblem } from "./errors.ts";
import { makePhotoFolder, roomIn } from "./files.ts";
import { developmentPages, readBuilt, servePages } from "./pages.ts";
import { routes, type Deps } from "./routes.ts";
import { showCode } from "./signin.ts";
import { DEMO_CODE, openDatabase, prepareDatabase } from "./start.ts";
import { STATBOTICS } from "./statbotics.ts";
import { BLUE_ALLIANCE, refreshActiveAnalysis, refreshAnalysis, refreshEvent } from "./tba.ts";

const ROOT = join(import.meta.dirname, "../.."), MINUTE = 60_000;

/** What tests put in the place of the real thing. */
interface Parts {
  db: Db;
  dist: string; // folder of the built app
  tba: string; // address of The Blue Alliance
  statbotics: string; // address of Statbotics
  run: Run; // runs pg_dump
}

export interface Running {
  url: string;
  db: Db;
  stop(): Promise<void>;
}

export async function start(config: Config, parts: Partial<Parts> = {}): Promise<Running> {
  const built = config.dev ? null : readBuilt(parts.dist ?? join(ROOT, "dist")); // first, because without an app there is nothing to start
  const db = parts.db ?? (await openDatabase(config));
  await prepareDatabase(db, config);
  makePhotoFolder(config.data);

  const stopping = new AbortController();
  const catchUp = () => updateViews(db);
  const statbotics = { base: parts.statbotics ?? STATBOTICS };
  const deps: Deps = {
    db,
    publicUrl: config.publicUrl,
    data: config.data,
    tba: { base: parts.tba ?? BLUE_ALLIANCE, key: config.tbaKey },
    statbotics,
    build: built?.build ?? "dev",
    version: JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version,
    room: () => roomIn(config.data),
    published: () => void catchUp().catch(e => logProblem("The tables for outside tools", e)),
    eventLoaded: key => void refreshAnalysis(db, deps.tba, statbotics, key, stopping.signal).catch(e => logProblem("Analysis", e)),
  };

  const server = createServer();
  let answer: RequestListener, closePages = async () => {};
  if (built) {
    const app = routes(deps);
    servePages(app, built, config.publicUrl);
    answer = getRequestListener(app.fetch);
  } else {
    ({ answer, close: closePages } = await developmentPages(server, deps));
  }
  server.on("request", answer);
  server.keepAliveTimeout = 65_000; // longer than the proxy in front, which would otherwise use a connection we have just closed
  // Vite would show files of this computer to the whole network, so development answers only to this computer.
  const host = config.dev ? "127.0.0.1" : undefined;
  try {
    await new Promise<void>((done, fail) => server.once("error", fail).listen(config.port, host, done));
  } catch (e) { // another program has the port, and then nothing of this one may stay behind
    await closePages();
    if (!parts.db) await db.close();
    throw e;
  }

  const timers = [
    every(MINUTE, "The tables for outside tools", catchUp),
    every(5 * MINUTE, "The Blue Alliance", async () => {
      await refreshEvent(db, deps.tba);
      await refreshActiveAnalysis(db, deps.tba, statbotics, stopping.signal);
    }),
  ];
  if (config.database && !config.dev) {
    const saving = { db, address: config.database, data: config.data, second: config.backup, run: parts.run ?? runProgram };
    timers.push(every(MINUTE, "The backup", () => backupWhenDue(saving, stopping.signal)));
  }

  return {
    url: "http://localhost:" + config.port,
    db,
    /** Lets requests that are under way finish, so nobody loses an upload to a new release. */
    async stop() {
      stopping.abort();
      const closed = new Promise(done => server.close(done));
      const sweep = setInterval(() => server.closeIdleConnections(), 100); // browsers keep connections open for the next request
      const patience = setTimeout(() => server.closeAllConnections(), 8000);
      await closePages();
      await Promise.all([closed, ...timers.map(timer => timer.stop())]);
      clearInterval(sweep);
      clearTimeout(patience);
      if (!parts.db) await db.close();
    },
  };
}

/** Never starts a second time while the last one is still running, and a failure does not end it. stop waits for the one that runs. */
function every(milliseconds: number, what: string, work: () => Promise<void>): { stop(): Promise<void> } {
  let running: Promise<void> | null = null;
  const timer = setInterval(() => {
    running ??= work().catch(e => logProblem(what, e)).finally(() => { running = null; });
  }, milliseconds);
  return {
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}

async function sayHello({ url, db }: Running, config: Config): Promise<void> {
  if (!config.dev) return console.log("Scouting is ready at " + config.publicUrl + ", on port " + config.port + ".");
  console.log("Scouting is ready at " + url + ".");
  console.log("  Team code   " + showCode(DEMO_CODE));
  console.log("  Admin link  " + (await inviteLink(db, config.publicUrl, "Demo admin")));
}

if (import.meta.main) {
  try {
    const config = readConfig(readEnvironment(), process.argv.includes("--dev"));
    const isFirst = config.dev && !config.database && !existsSync(config.data);
    if (isFirst) console.log("Making the development database. Only the first start takes this long.");
    const running = await start(config);
    await sayHello(running, config);
    for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void running.stop().then(() => process.exit(0)));
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === "EADDRINUSE") console.error("Another program uses this port. Stop it, or set PORT to another number.");
    else if (isSentence(e)) console.error(e.message);
    else logProblem("The server cannot start", e);
    process.exit(1);
  }
}
