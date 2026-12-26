// The whole server as one process: what was built, and development.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { Bundle } from "../../src/shared/api.ts";
import { uuid } from "../../src/shared/text.ts";
import { readConfig } from "../../src/server/config.ts";
import type { Db } from "../../src/server/db/open.ts";
import { setting } from "../../src/server/db/settings.ts";
import { start, type Running } from "../../src/server/main.ts";
import { readBuilt, servePages } from "../../src/server/pages.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { jpeg, tempFolder } from "../help/app.ts";
import { onBoth } from "../help/db.ts";
import { freePort, STOPPER, withPort } from "../help/ports.ts";

const WORKER = "// the service worker\nself.addEventListener('install', () => {});\n";
/** The smallest app that has one of everything. */
function madeUpDist(script = "console.log('app')"): string {
  const folder = tempFolder(), files: Record<string, string | Uint8Array> = {
    "index.html": '<!doctype html><html><head><meta name="build" content="dev"><title>Scouting</title></head>'
      + '<body><script type="module" src="/assets/index-1a2b.js"></script></body></html>',
    "sw.js": WORKER, "manifest.webmanifest": '{"name":"Scouting"}', "assets/index-1a2b.js": script + "//" + "x".repeat(3000),
    "assets/index-1a2b.js.map": "{}", "assets/index-3c4d.css": "body{}",
    "assets/atkinson-5e6f.woff2": jpeg(500), "icons/icon-192.png": jpeg(300),
  };
  for (const folderIn of ["assets", "icons"]) mkdirSync(join(folder, folderIn));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  return folder;
}

async function withServer(db: Db, run: (server: Running, dist: string) => Promise<void>): Promise<void> {
  const dist = madeUpDist(), env = { DATABASE_URL: "postgres://nobody@localhost/unused", DATA_DIR: tempFolder() };
  const server = await withPort(port => start(readConfig({
    ...env, PORT: String(port), PUBLIC_URL: "http://localhost:" + port,
  }, false), { db, dist }));
  try {
    await run(server, dist);
  } finally {
    await server.stop();
  }
}
const sha256 = (bytes: ArrayBuffer) => "sha256-" + createHash("sha256").update(new Uint8Array(bytes)).digest("base64");
/** Runs the line the server made, the way a browser would. */
function readWorker(text: string): { BUILD: string; FILES: [name: string, hash: string][] } {
  return new Function(text.split("\n")[0] + " return { BUILD, FILES };")();
}

onBoth("the service worker knows the fingerprint of every file exactly as it is served", db => withServer(db, async ({ url }) => {
  const text = await (await fetch(url + "/sw.js")).text(), { BUILD, FILES } = readWorker(text);
  assert.equal(text.split("\n").slice(1).join("\n"), WORKER);
  assert.deepEqual(FILES.map(([name]) => name).sort(), [
    "/assets/atkinson-5e6f.woff2", "/assets/index-1a2b.js", "/assets/index-3c4d.css", "/icons/icon-192.png", "/index.html",
    "/manifest.webmanifest",
  ]);
  for (const [name, integrity] of FILES) {
    // Throws when it does not fit, as it does in a browser.
    const bytes = await (await fetch(url + name, { integrity, cache: "reload" })).arrayBuffer();
    assert.equal(sha256(bytes), integrity, name);
  }
  assert.match(await (await fetch(url + "/")).text(), new RegExp('<meta name="build" content="' + BUILD + '">'));
  assert.deepEqual(await (await fetch(url + "/health")).json(), { ok: true, version: "2027.0.0", build: BUILD, database: true });
}));

test("the build number depends on the content of every file and on nothing else", () => {
  const build = (change: (folder: string) => void) => {
    const folder = madeUpDist();
    writeFileSync(join(folder, "assets/atkinson-5e6f.woff2"), "font");
    writeFileSync(join(folder, "icons/icon-192.png"), "icon");
    change(folder);
    return readBuilt(folder).build;
  };
  const same = build(() => {});
  assert.match(same, /^[0-9a-f]{12}$/);
  assert.equal(build(() => {}), same);
  for (const name of ["index.html", "sw.js", "assets/index-3c4d.css", "icons/icon-192.png"])
    assert.notEqual(
      build(folder => writeFileSync(join(folder, name), name === "index.html" ? '<meta name="build" content="dev">' : "changed")), same,
      name,
    );
});

test("a file of the app can have any name, and a phone finds it where the service worker looks for it", async () => {
  const dist = madeUpDist(), app = new Hono(), sha = async (answer: Response) => sha256(await answer.arrayBuffer());
  const names = ["LICENSE", "notes.tar-gz", "icons/my logo.png", "icons/Größe.png", "icons/a+b&c,50%.png", "icons/no#1.png"];
  for (const name of names) writeFileSync(join(dist, name), "content of " + name);
  servePages(app, readBuilt(dist), "https://scouting.test");
  for (const [path, lasts] of [["/", "max-age=31536000"], ["/sw.js", null]] as const)
    assert.equal((await app.request(path)).headers.get("strict-transport-security"), lasts, "with https a browser comes back with https, whatever somebody types");
  const { FILES } = readWorker(await (await app.request("/sw.js")).text());
  assert.equal(FILES.length, 6 + names.length);
  for (const [name, hash] of FILES) {
    const address = new URL(name, "http://localhost"); // as a browser reads it
    assert.equal(address.pathname, name);
    assert.equal(await sha(await app.request(address.href)), hash, "without the right hash a phone would store nothing at all: " + name);
  }
});

onBoth("pages are always asked for anew, files under assets never", db => withServer(db, async ({ url }) => {
  const kept = async (path: string) => (await fetch(url + path)).headers.get("cache-control");
  for (const path of [
    "/", "/index.html", "/match/qm14", "/sw.js", "/manifest.webmanifest",
  ]) assert.equal(await kept(path), "no-cache", path);
  assert.equal(await kept("/assets/index-1a2b.js"), "public, max-age=31536000, immutable");
  assert.equal((await fetch(url + "/")).headers.get("strict-transport-security"), null, "on localhost there is no https");
  const { headers } = await fetch(url + "/"), etag = headers.get("etag")!;
  assert.equal((await fetch(url + "/", { headers: { "if-none-match": etag } })).status, 304);
  assert.match(headers.get("content-security-policy")!, /default-src 'self'.*form-action 'self'/);
  assert.equal((await fetch(url + "/assets/index-1a2b.js")).headers.get("content-encoding"), "gzip");
}));

onBoth("every address without a file ending is the app, and nothing else pretends to be", db => withServer(db, async ({ url }) => {
  for (const path of ["/", "/open", "/fill/match/qm14", "/team/9980B"]) {
    const answer = await fetch(url + path);
    assert.deepEqual([answer.status, answer.headers.get("content-type")], [200, "text/html; charset=utf-8"], path);
  }
  for (const path of ["/assets/index-old.js", "/robots.txt", "/.env", "/..%2f..%2fpackage.json", "/api/nothing", "/export/a/b", "/api"]) {
    const answer = await fetch(url + path), body = await answer.json();
    assert.deepEqual([answer.status, Object.keys(body)], [404, ["error"]], path);
  }
  assert.equal((await fetch(url + "/fill", { method: "POST" })).status, 404);
}));

onBoth("a release that is being copied over the old one never mixes with it", db => withServer(db, async ({ url }, dist) => {
  const { FILES } = readWorker(await (await fetch(url + "/sw.js")).text());
  writeFileSync(join(dist, "index.html"), "half a rele");
  rmSync(join(dist, "assets/index-1a2b.js"));
  for (const [name, hash] of FILES) assert.equal(sha256(await (await fetch(url + name)).arrayBuffer()), hash, name);
}));

test("without a built app the server says what to do and does not start", async () => {
  const config = readConfig({ DATABASE_URL: "postgres://localhost/x", PUBLIC_URL: "https://scouting.test" }, false);
  await assert.rejects(start(config, { dist: tempFolder() }), { message: "The built app is not there. Run npm run build first." });
  const odd = madeUpDist();
  writeFileSync(join(odd, "index.html"), "<html></html>");
  assert.throws(() => readBuilt(odd), /no place for the build number/);
});

onBoth("an upload that is under way when the server stops still arrives, and nothing new gets in", db => withServer(db, async server => {
  const { port } = new URL(server.url), id = uuid(), bytes = jpeg(200_000), half = 100_000;
  const joined = await fetch(server.url + "/api/join", {
    method: "POST", body: JSON.stringify({ code: await setting(db, "teamCode"), name: "Avery", installation: uuid() }),
  });
  const cookie = joined.headers.get("set-cookie")!.split(";")[0]!;
  assert.doesNotMatch(joined.headers.get("set-cookie")!, /Secure/, "a browser would drop a secure cookie on localhost");

  /** On a connection of its own. status is 0 when nobody answers. */
  const ask = (method: string, path: string, headers = {}) => {
    const sending = request({ port, method, path, agent: false, headers: { cookie, ...headers } });
    const status = new Promise<number>(done => sending.on("response", answer => done(answer.statusCode!)).on("error", () => done(0)));
    return { sending, status };
  };
  const place = { "content-length": bytes.length, "x-report": uuid(), "x-question": "q_1", "x-sha256": fingerprint(bytes) };
  const upload = ask("PUT", "/api/photos/" + id, place);
  await new Promise(done => upload.sending.write(bytes.subarray(0, half), done));
  await new Promise(done => setTimeout(done, 200)); // it has begun over there too

  const stopped = server.stop(), late = ask("GET", "/api/bundle");
  late.sending.end();
  // Another test can take the port at once. Its server does not know this phone, so only ours could say 200.
  assert.notEqual(await late.status, 200);
  upload.sending.end(bytes.subarray(half));
  assert.equal(await upload.status, 200);
  await stopped;
  assert.equal((await db.query("select count(*) as n from app.photos"))[0]!.n, 1);
}));

/* ---------- as a process of its own ---------- */

function run(args: string[], env: Record<string, string>, cwd: string) {
  const child = spawn(process.execPath, ["--import", STOPPER, resolve("src/server/main.ts"), ...args], {
    cwd, env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, ...env } as NodeJS.ProcessEnv,
  });
  let said = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", text => { said += text; });
  const ended = new Promise<number | null>(done => child.on("exit", done));
  return {
    child, ended, said: () => said,
    async until(words: RegExp) {
      for (let n = 0; n < 600 && !words.test(said) && child.exitCode === null; n++) await new Promise(done => setTimeout(done, 100));
      return words.exec(said) ?? assert.fail("The server never said " + words + " but: " + said);
    },
  };
}

test("the server says in one sentence what is missing and stops", async () => {
  const server = run([], { TOOLS_PASSWORD: "geheim" }, tempFolder());
  assert.equal(await server.ended, 1);
  assert.equal(server.said().trim(), "Set DATABASE_URL and PUBLIC_URL before starting the server. The README says what belongs there.");
});

/** In a folder of its own, as npm run dev would do it in the folder of the project. */
const develop = (cwd: string, more: Record<string, string> = {}) => withPort(async port => {
  const env = { ...more, PORT: String(port) }, server = run(["--dev"], env, cwd);
  const [said] = await server.until(/Admin link|uses this port/);
  if (said === "uses this port") throw Object.assign(new Error(said), { code: "EADDRINUSE" });
  return { server, env, url: "http://localhost:" + port };
});

test("development goes on when the file .env changes while it runs", async () => {
  const cwd = tempFolder(), file = join(cwd, ".env");
  writeFileSync(file, ""); // Vite can miss a file that is new, but not a change in one that was there
  const { server, url } = await develop(cwd);
  const health = async () => (await (await fetch(url + "/health")).json()) as { ok?: boolean };
  try {
    assert.equal((await health()).ok, true);
    for (let n = 0; n < 60 && !/restarting server/.test(server.said()); n++) { // on a busy computer it begins to watch a little later
      writeFileSync(file, "# " + n + "\n");
      await new Promise(done => setTimeout(done, 500));
    }
    await server.until(/server restarted/);
    assert.equal((await health()).ok, true);
  } finally {
    server.child.stdin.write("SIGTERM\n");
    await server.ended;
  }
});

test("development starts by itself with a demo event that is going on now, whatever the environment says, and stops cleanly", async () => {
  const TZ = new Date().getUTCHours() < 12 ? "Etc/GMT+12" : "Etc/GMT-14"; // a place where it is another day than in Greenwich
  const cwd = tempFolder(), { server, env, url } = await develop(cwd, {
    DATABASE_URL: "postgres://scout:geheim@production.invalid/scouting", DATA_DIR: join(cwd, "real"),
    PUBLIC_URL: "https://scouting.example.org", TZ,
  });
  try {
    const link = (await server.until(/Admin link +(\S+)/))[1]!;
    const [page, invite] = link.split("#");
    const send = (path: string, body: object) => fetch(url + path, { method: "POST", body: JSON.stringify(body) });
    assert.equal(page, url + "/open");
    assert.deepEqual(await (await fetch(url + "/health")).json(), { ok: true, version: "2027.0.0", build: "dev", database: true });

    const joined = await send("/api/join", { code: "demo-demo", name: "Avery", installation: uuid() });
    const cookie = joined.headers.get("set-cookie")!.split(";")[0]!;
    const { event, designs } = (await (await fetch(url + "/api/bundle", { headers: { cookie } })).json()) as Bundle;
    const now = Date.now() / 1000;
    assert.equal(event!.key, "2027demo");
    assert.equal(event!.starts, new Date().toLocaleDateString("en-CA", { timeZone: TZ }), "or the app would say that it begins tomorrow");
    assert.equal(event!.matches.filter(m => m.time! < now).length, 8);
    assert.ok(event!.matches[8]!.time! - now < 600, "the next match starts soon");
    assert.equal(designs.length, 7);

    const opened = await send("/api/admin/open", { invite, name: "Sam", installation: uuid() });
    const boss = opened.headers.get("set-cookie")!.split(";")[0]!;
    const table = await (await fetch(url + "/export/match.csv", { headers: { cookie: boss } })).text();
    assert.equal(table.trim().split("\r\n").length, 1 + 6 * 6, "the first six matches have their reports, and the last two that are over still miss them");
    assert.match(await (await fetch(url + "/anything")).text(), /@vite\/client/);

    const socket = new WebSocket("ws://localhost:" + env.PORT + "/", "vite-ping"); // hot reload listens on the same port
    assert.equal(await new Promise(done => { socket.onopen = () => done("open"); socket.onerror = () => done("error"); }), "open");
    server.child.stdin.write("SIGTERM\n");
    assert.equal(await server.ended, 0);
    assert.doesNotMatch(server.said(), /geheim|production/);

    const again = run(["--dev"], env, cwd); // the data is still there, and the lock is gone
    await again.until(/Admin link/);
    assert.equal((await fetch(url + "/api/bundle", { headers: { cookie } })).status, 200);
    again.child.stdin.write("SIGINT\n");
    assert.equal(await again.ended, 0);
  } finally {
    server.child.kill();
  }
});

test("a server that cannot have its port lets go of everything again", async () => {
  const other = await withPort(port => new Promise<Server>((done, fail) => {
    const server = createServer().once("error", fail).listen(port, "127.0.0.1", () => done(server));
  }));
  const port = String((other.address() as AddressInfo).port), data = tempFolder();
  await assert.rejects(start({ ...readConfig({ PORT: port }, true), data }), { code: "EADDRINUSE" });
  assert.equal(existsSync(join(data, "db.lock")), false, "or nobody could open this database again");
  other.close();
});

onBoth("development refuses a database that belongs to a real server before it changes anything", async db => {
  await withServer(db, async () => {});
  await db.query("update app.settings set value = '0' where key = 'step'"); // as if this code had a step that no release has yet
  const code = await setting(db, "teamCode"), config = { ...readConfig({ PORT: String(await freePort()) }, true), data: tempFolder() };
  const started = start(config, { db }).then(server => server.stop()); // should it start after all, it must not keep this test waiting
  await assert.rejects(started, /This is not a development database/);
  assert.equal(await setting(db, "teamCode"), code);
  assert.equal(await setting(db, "development"), null);
});
