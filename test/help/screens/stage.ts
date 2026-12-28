// What the browser tests of the screens need: the app as it is built for an event, the real server with its demo event, and Chrome.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before } from "node:test";
import type { Browser, BrowserContextOptions, Page } from "playwright-core";
import { build } from "vite";
import { readConfig, type Config } from "../../../src/server/config.ts";
import { openEmbedded, type Db } from "../../../src/server/db/open.ts";
import { start, type Running } from "../../../src/server/main.ts";
import { prepareDatabase, startDemo } from "../../../src/server/start.ts";
import { standIn } from "../backup.ts";
import { KillableChrome, newDevice, startChrome, watch } from "../browser.ts";
import { wholeDatabase } from "../db.ts";
import { withPort } from "../ports.ts";

export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
export const LAPTOP = { viewport: { width: 1280, height: 720 } };

interface Wishes {
  /** The demo event is going on. Or everything is as after the very first start, and that on a real PostgreSQL when there is one. */
  begin?: "demo event" | "first start";
  /** Vue warns about mistakes only in a build for development. That one has no service worker, so it does not open without signal. */
  kind?: "production" | "development";
  /** For a server with a key for The Blue Alliance: starts what takes its place, and gives the address. */
  tba?: () => Promise<string>;
  /** Runs once, when everything stands. Hooks of their own would not wait for the one here. */
  then?: () => Promise<void>;
}
export interface Stage {
  url: string;
  db: Db;
  data: string; // folder of the photos
  chrome: Browser;
  problems: string[]; // errors and warnings of all pages so far
  /**
   * A phone of its own, with empty storage. It has not opened the app yet.
   * Nobody waits half a second after each change of screen, unless the test is about that.
   */
  phone(more?: BrowserContextOptions, rests?: "short rests" | "real rests"): Promise<Page>;
  /** Everything as on the first day with the demo event. */
  fresh(): Promise<void>;
  /** For the start of a test: nothing that a page of the test before has asked for can change anything from now on. */
  signOutAll(): Promise<void>;
  /** The server is gone, as without signal. */
  goDown(): Promise<void>;
  comeBack(): Promise<void>;
  /** The server comes back with another version of the app. The mark makes it different. */
  release(mark: string): Promise<void>;
}

/** What the server is answering now. It goes on with that also when the page that has asked is closed, so the end of a connection says nothing. */
const atWork = new Set<Promise<unknown>>();
const { on } = Server.prototype;
Server.prototype.on = function (this: Server, name: string, answer: (...all: any[]) => unknown): Server {
  return on.call(this, name, name !== "request" ? answer : (...all) => {
    const work = Promise.resolve(answer(...all)).finally(() => atWork.delete(work));
    atWork.add(work);
  });
};

/** Whoever uses it removes it, after everything that holds a file in it is closed. */
export function tempFolder(): { folder: string; remove(): void } {
  const folder = mkdtempSync(join(tmpdir(), "screens-"));
  return { folder, remove: () => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) };
}

/** Call it once at the top of a test file. */
export function stage({ begin = "demo event", kind = "production", tba, then }: Wishes = {}): Stage {
  const temp = tempFolder(), dist = join(temp.folder, "dist"), data = join(temp.folder, "data");
  const here = { problems: [] as string[], data } as Stage;
  let running: Running | null = null, port = 0, alliance: string | undefined, drop = () => here.db?.close();

  const configFor = (port: number): Config => {
    const url = "http://localhost:" + port, nowhere = "postgres://nobody@localhost/unused"; // the database comes ready-made below
    const env = { DATABASE_URL: nowhere, DATA_DIR: data, PORT: String(port), PUBLIC_URL: url, TBA_KEY: tba && "key" };
    const config = readConfig(env, false);
    // Without the address of a database the server makes no backups by itself. They would change the Setup screen in the middle of a test.
    return begin === "demo event" ? { ...config, database: null } : config;
  };
  const serve = (own?: number) => withPort(async wanted => {
    running = await start(configFor(wanted), { db: here.db, dist, tba: alliance, statbotics: "http://127.0.0.1:1", run: standIn(here.db) });
    port = wanted;
  }, own);

  const stop = async () => {
    await running?.stop();
    running = null;
  };
  here.signOutAll = async () => {
    await here.db.query("delete from app.devices"); // first, so that the server refuses what it begins after this
    await Promise.all(atWork);
  };
  here.fresh = async () => {
    await here.signOutAll();
    await here.db.query("drop schema if exists app cascade; drop schema public cascade; create schema public");
    await prepareDatabase(here.db, configFor(port));
    await startDemo(here.db);
  };
  here.goDown = stop;
  here.comeBack = () => serve(port);
  here.release = async mark => {
    await here.goDown();
    const page = join(dist, "index.html"), html = readFileSync(page, "utf8").replace(/<meta name="release"[^>]*>/, "");
    writeFileSync(page, html.replace("</head>", '<meta name="release" content="' + mark + '"></head>'));
    await here.comeBack();
  };
  here.phone = async (more = PHONE, rests = "short rests") => {
    const context = await newDevice(here.chrome, more), page = await context.newPage();
    if (rests === "short rests") await context.addInitScript(shortenRests);
    watch(page, here.problems);
    return page;
  };

  before(async () => {
    process.env.NODE_ENV = kind;
    await build({ logLevel: "error", build: { outDir: dist, emptyOutDir: true } });
    if (begin === "first start") ({ db: here.db, drop } = await wholeDatabase());
    else here.db = await openEmbedded(null);
    alliance = await tba?.();
    await serve();
    if (begin === "demo event") await startDemo(here.db);
    here.url = "http://localhost:" + port;
    here.chrome = await startChrome();
    await then?.();
  });
  after(async () => {
    await here.chrome?.close();
    await stop();
    await drop();
    temp.remove();
  });
  return here;
}

/** Runs in the page. The half second is the only wait of this length. */
export function shortenRests(): void {
  const real = window.setTimeout.bind(window);
  window.setTimeout = ((work: () => void, ms?: number, ...more: unknown[]) => real(work, ms === 500 ? 20 : ms, ...more)) as typeof setTimeout;
}

/* ---------- a phone that can be killed ---------- */

interface KillablePhone {
  /** Starts it and gives its first page. */
  start(): Promise<Page>;
  /** Every process is gone at once, as when the battery is empty. */
  kill(): Promise<void>;
  /** Closed by a person. */
  close(): Promise<void>;
}

/** Call it at the top of a test file. */
export function killablePhone(problems: Stage["problems"]): KillablePhone {
  const chrome = new KillableChrome(PHONE);
  after(() => chrome.remove());
  return {
    async start() {
      const context = await chrome.start();
      await context.addInitScript(shortenRests);
      const page = context.pages()[0] ?? (await context.newPage());
      watch(page, problems);
      return page;
    },
    kill: async () => (await chrome.aim())(),
    close: () => chrome.close(),
  };
}
