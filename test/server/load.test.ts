// An event day in a minute: many phones on a bad network, an admin who publishes, and an outside tool that reads and never finishes.
// LOAD=100 gives the full size: 8 phones with 100 reports each, and then the real timer has to bring the tables up to date.
// The role for outside tools belongs to the whole database server. So all tests that change it stand in this file, one after the other.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { Bundle, DesignFile, Status } from "../../src/shared/api.ts";
import { itemsOf, startAnswers } from "../../src/shared/form.ts";
import { hashOf, uuid } from "../../src/shared/text.ts";
import type { Answers, FormDoc, Item, Report } from "../../src/shared/types.ts";
import { statusOf } from "../../src/server/admin.ts";
import { readConfig } from "../../src/server/config.ts";
import { openServer } from "../../src/server/db/open.ts";
import { makeInvite } from "../../src/server/db/people.ts";
import { tryPublish } from "../../src/server/db/publish.ts";
import { newResults } from "../../src/server/db/results.ts";
import { saveSetting, setting } from "../../src/server/db/settings.ts";
import { letToolsIn, prepareTools, updateViews } from "../../src/server/db/views.ts";
import { photoFolder } from "../../src/server/files.ts";
import { start, type Running } from "../../src/server/main.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { held, itemByColumn, jpeg, makeApp, tempFolder } from "../help/app.ts";
import { onServer } from "../help/db.ts";
import { withPort } from "../help/ports.ts";

const PASSWORD = "tools-for-this-test";
const CLOSE_AGAIN = "alter role tools nologin password null connection limit -1; alter role tools reset all";
const signInAsTool = (address: string, password: string) =>
  new pg.Client({
    connectionString: Object.assign(new URL(address), { username: "tools", password: encodeURIComponent(password) }).href,
    application_name: "Tableau",
  });

/** The whole server on this database. Neither the app nor the backup is what these tests are about. */
async function serve(address: string, data: string): Promise<Running> {
  const dist = tempFolder(), env = { DATABASE_URL: address, DATA_DIR: data, TOOLS_PASSWORD: PASSWORD };
  writeFileSync(join(dist, "index.html"), '<meta name="build" content="dev">');
  writeFileSync(join(dist, "sw.js"), "");
  return withPort(port => {
    const config = readConfig({ ...env, PORT: String(port), PUBLIC_URL: "http://localhost:" + port }, false);
    return start(config, { dist, run: async () => {} });
  });
}

onServer("outside tools sign in with the password of the day, and with none when there is none", async (db, address) => {
  await makeApp(db);
  const enter = async (password: string) => {
    const tool = signInAsTool(address, password);
    try {
      await tool.connect();
      return (await tool.query("select current_user as who, (select count(*)::int from match_reports) as reports")).rows[0];
    } finally {
      await tool.end();
    }
  };
  try {
    for (const password of ["first pass word", "Zweites'Paßwort\"%"]) {
      await letToolsIn(db, password);
      assert.deepEqual(await enter(password), { who: "tools", reports: 0 });
    }
    await assert.rejects(enter("first pass word"), /password authentication failed/);
    await letToolsIn(db, null); // the server starts without TOOLS_PASSWORD
    await assert.rejects(enter("Zweites'Paßwort\"%"), /password authentication failed|not permitted to log in/);
  } finally {
    await db.query(CLOSE_AGAIN);
  }
});

onServer("two servers that start together both let outside tools in", async (db, address) => {
  const others = [openServer(address), openServer(address)];
  try {
    for (let n = 0; n < 20; n++) await Promise.all(others.map(async other => { await prepareTools(other); await letToolsIn(other, PASSWORD); }));
  } finally {
    await Promise.all(others.map(other => other.close()));
    await db.query(CLOSE_AGAIN);
  }
});

onServer("a tool that never closes its connections cannot take the last ones away from the app", async (db, address) => {
  await makeApp(db);
  const tools = Array.from({ length: 11 }, () => signInAsTool(address, PASSWORD));
  try {
    await letToolsIn(db, PASSWORD);
    // PostgreSQL counts only roughly when several come at once, and can refuse two for one place. So the last one comes alone.
    await Promise.all(tools.slice(0, 10).map(tool => tool.connect()));
    await assert.rejects(tools[10]!.connect(), /^error: too many connections for role "tools"$/);
  } finally {
    await Promise.allSettled(tools.map(tool => tool.end()));
    await db.query(CLOSE_AGAIN);
  }
});

onServer("a database user who may not change roles is enough for scouts, and Setup says what is missing", async (db, address) => {
  const database = new URL(address).pathname.slice(1), user = database + "_user";
  await db.query(`
    drop schema app cascade;
    create role ${user} login password 'x';
    alter schema public owner to ${user};
    grant create on database ${database} to ${user}`);
  const server = await serve(Object.assign(new URL(address), { username: user, password: "x" }).href, tempFolder());
  try {
    assert.equal((await fetch(server.url + "/health")).status, 200);
    assert.match((await statusOf(server.db, false, null)).tables.problem!, /^Outside programs cannot sign in to the tables\./);
    assert.equal((await server.db.query("select count(*) as n from match_reports"))[0]!.n, 0);
  } finally {
    await server.stop();
    await db.query(`reassign owned by ${user} to current_user; drop owned by ${user}; drop role ${user}`);
  }
});

const PHONES = 8, EACH = Number(process.env.LOAD ?? 12), FULL = EACH >= 100;
const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

/** Looks random and is the same in every run. */
let seed = 20270309;
const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
const chance = (share: number) => random() < share;

const times: number[] = [];
let sent = 0, repeated = 0, thrownAway = 0;

/** A phone in a crowd: one request in four goes out twice, and some answers never arrive, although the server may have done its work. */
class Browser {
  cookie = "";
  installation = uuid();
  url: string;
  constructor(url: string) {
    this.url = url;
  }
  async ask(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<any> {
    const start = performance.now();
    const answer = await fetch(this.url + path, {
      method, signal, headers: { cookie: this.cookie, ...headers },
      body: body instanceof Uint8Array ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
    });
    const reply = await answer.json();
    times.push(performance.now() - start);
    this.cookie = answer.headers.get("set-cookie")?.split(";")[0] ?? this.cookie;
    assert.equal(answer.status, 200, method + " " + path + ": " + JSON.stringify(reply));
    return reply;
  }
  async deliver(path: string, body: unknown, headers: Record<string, string>, confirmed: (reply: any) => boolean): Promise<void> {
    for (;;) {
      const twice = chance(0.25);
      const lost = chance(0.15);
      const cut = lost && chance(0.5) ? AbortSignal.timeout(1 + Math.floor(random() * 30)) : undefined;
      sent += twice ? 2 : 1;
      repeated += twice ? 1 : 0;
      const [first] = await Promise.allSettled(Array.from({ length: twice ? 2 : 1 }, () => this.ask("PUT", path, body, headers, cut)));
      if (first!.status === "rejected" && !cut) throw first!.reason;
      if (!lost && first!.status === "fulfilled" && confirmed(first!.value)) return;
      thrownAway++; // the phone knows nothing about it, so it sends again
    }
  }
}

interface Work {
  reports: Report[]; // as the phone holds them at the end
  photos: Map<string, { report: string; bytes: Uint8Array<ArrayBuffer> }>;
}

async function scoutAllDay(phone: Browser, done: () => void): Promise<Work> {
  const work: Work = { reports: [], photos: new Map() };
  let bundle: Bundle = await phone.ask("GET", "/api/bundle");
  for (let n = 0; n < EACH; n++) {
    if (n % 10 === 9) bundle = await phone.ask("GET", "/api/bundle"); // now and then it hears of a new version
    const design = bundle.designs.find(d => d.slug === (n % 2 ? "pit" : "match"))!;
    const doc = design.live.doc as FormDoc;
    const camera = itemsOf(doc).find(i => i.type === "photo")!;
    const answers: Answers = startAnswers(doc), pictures = [uuid(), uuid()], now = new Date().toISOString();
    if (n % 2) answers[itemByColumn(doc, "prog_lang").id] = itemByColumn(doc, "prog_lang").options![Math.floor(n / 2) % 4]!.id;
    else answers[itemByColumn(doc, "auto_cycles").id] = n % 9;
    answers[camera.id] = pictures;
    let report: Report = {
      id: uuid(), form: design.id, version: design.live.id, revision: 1, event: "2027load", match: n % 2 ? null : "qm" + (n + 1),
      team: String(9971 + (n % 18)), seat: n % 2 ? null : "red1",
      scout: "Scout", outcome: "played", answers, untapped: [], startedAt: now, savedAt: now,
    };
    const send = async () => {
      const hash = await hashOf(report);
      await phone.deliver(
        "/api/reports/" + report.id, { report, hash, clock: new Date().toISOString() }, {},
        r => r.id === report.id && r.revision === report.revision && r.hash === hash && !r.aside,
      );
    };
    await send();
    for (const id of pictures) {
      const bytes = jpeg(100_000 + Math.floor(random() * 200_000)), sha256 = fingerprint(bytes);
      work.photos.set(id, { report: report.id, bytes });
      await phone.deliver("/api/photos/" + id, bytes, {
        "x-report": report.id, "x-question": camera.id, "x-sha256": sha256,
      }, r => r.id === id && r.sha256 === sha256);
    }
    if (chance(0.1)) {
      report = { ...report, revision: 2, team: "9988" };
      await send();
    }
    work.reports.push(report);
    done();
  }
  return work;
}

const TITLE = PHONES + " phones with " + EACH + " reports each, repeats, lost answers, publishes and a slow tool: all is there exactly once";

onServer(TITLE, async (db, address) => {
  const data = tempFolder(), server = await serve(address, data), { url } = server;
  const code = await setting(db, "teamCode"), boss = new Browser(url), tool = signInAsTool(address, PASSWORD);
  try {
    await tool.connect();
    await saveSetting(db, "event", "practice");
    await boss.ask("POST", "/api/admin/open", { invite: await makeInvite(db, "Sam"), name: "Sam", installation: boss.installation });
    const publish = async (slug: string, change: (doc: FormDoc) => void) => {
      const { base, doc } = (await boss.ask("GET", "/api/admin/designs/" + slug)) as DesignFile, start = performance.now();
      change(doc as FormDoc);
      const { asks } = await tryPublish(db, slug, { doc, base, same: [], note: "" });
      await boss.ask("POST", "/api/admin/designs/" + slug + "/publish", { doc, base, same: asks, note: "" });
      return Math.round(performance.now() - start);
    };
    const item = (id: string, type: string, label: string): Item => ({ id, type, label, width: "full", set: {} });
    await publish("match", doc => doc.pages[1]!.items.push(item("q_photo1", "photo", "Robot"))); // so that every report can have photos
    await updateViews(db);

    // The tool opens both tables and then does nothing for the rest of the day.
    await tool.query("begin; select count(*) from match_reports; select count(*) from pit_reports");
    // Somebody on another screen always asks for what is new.
    const seen = new Set<string>();
    let sending = true;
    const watching = (async () => {
      for (let last = 0, more = true; more; await wait(20)) {
        more = sending;
        const { rows, upTo } = await newResults(db, "2027load", last, false);
        for (const row of rows) seen.add(row.id);
        last = upTo;
      }
    })();

    const phones = await Promise.all(Array.from({ length: PHONES }, async (_, n) => {
      const phone = new Browser(url);
      await phone.ask("POST", "/api/join", { code, name: "Scout " + n, installation: phone.installation });
      return phone;
    }));
    // Some machines need a second for every new connection to the database, and that says nothing about how long a publish waits.
    await Promise.all(Array.from({ length: 10 }, () => server.db.query("select pg_sleep(0.2)")));
    const began = performance.now(), publishes: number[] = [], all = PHONES * EACH, waited: (string | null)[] = [];
    let ready = 0;
    const admin = (async () => {
      const at = async (share: number) => { while (ready < all * share) await wait(10); };
      await at(0.2);
      publishes.push(await publish("match", doc => doc.pages[0]!.items.push(item("q_fouls1", "counter", "Fouls"))));
      await at(0.4);
      publishes.push(await publish("pit", doc => { itemByColumn(doc, "prog_lang").options![0]!.label = "Java or Kotlin"; }));
      await at(0.6);
      publishes.push(await publish("match", doc => doc.pages[0]!.items.push(item("q_climb1", "counter", "Climb"))));
      while (!waited.at(-1)) { waited.push(((await boss.ask("GET", "/api/admin/status")) as Status).tables.problem); await wait(100); }
    })();
    const work = await Promise.all(phones.map(phone => scoutAllDay(phone, () => { ready++; })));
    await admin;
    const seconds = (performance.now() - began) / 1000;
    sending = false;
    await watching;

    const reports = work.flatMap(w => w.reports), photos = work.flatMap(w => [...w.photos]);
    assert.equal(reports.length, all);

    // Every report is there once, exactly as its phone holds it, and nothing had to be set aside.
    const rows = new Map((await db.query("select id, sent, revision, number from app.reports")).map(r => [r.id, r]));
    assert.equal(rows.size, reports.length);
    for (const report of reports) assert.deepEqual(rows.get(report.id)!.sent, report);
    assert.equal(new Set([...rows.values()].map(r => r.number)).size, reports.length, "no number was given twice");
    assert.deepEqual(await db.query("select why from app.set_aside"), []);
    assert.equal(seen.size, reports.length, "and the other screen has heard of every one");

    // Every photo is there once, whole, and nothing half-done lies around.
    assert.equal((await db.query("select count(*) as n from app.photos"))[0]!.n, photos.length);
    assert.deepEqual(readdirSync(photoFolder(data)).sort(), photos.map(([id]) => id + ".jpg").sort());
    for (const [id, { bytes }] of photos) assert.equal(fingerprint(readFileSync(join(photoFolder(data), id + ".jpg"))), fingerprint(bytes));

    // Each phone hears that the server lacks nothing.
    for (const [n, phone] of phones.entries()) {
      const mine = work[n]!;
      const hello = {
        app: "x", versions: [], reports: await Promise.all(mine.reports.map(held)),
        photos: [...mine.photos].map(([id, p]) => ({ id, report: p.report, sha256: fingerprint(p.bytes) })),
      };
      assert.deepEqual((await phone.ask("POST", "/api/hello", hello)).lacks, { reports: [], photos: [], versions: [] });
    }

    // The tables waited for the tool, said so, and follow as soon as it lets go.
    assert.match(waited.at(-1)!, /The table \w+_reports still has the columns from before the last publish/);
    await tool.query("commit");
    const freed = performance.now();
    if (!FULL) await updateViews(db);
    while (((await boss.ask("GET", "/api/admin/status")) as Status).tables.problem) {
      assert.ok(performance.now() - freed < 70_000, "the timer has not come by");
      await wait(500);
    }
    const caughtUp = Math.round((performance.now() - freed) / 1000);
    const sum = reports.reduce((total, r) => total + Number(r.answers.q_7b5aaf2d2d76 ?? 0), 0);
    const { rows: [match] } = await tool.query(`
      select count(*)::int as reports, sum(auto_cycles)::int as cycles, count(fouls)::int as fouls, count(climb)::int as climbs
      from match_reports`);
    const { rows: [pit] } = await tool.query(`
      select count(*)::int as reports, count(*) filter (where prog_lang = 'Java or Kotlin')::int as java,
        count(*) filter (where prog_lang = 'Java')::int as old
      from pit_reports`);
    const has = (id: string) => reports.filter(r => id in r.answers).length;
    assert.deepEqual(match, { reports: all / 2, cycles: sum, fouls: has("q_fouls1"), climbs: has("q_climb1") });
    assert.equal(pit.reports, all / 2);
    assert.ok(pit.java > 0 && pit.old === 0, "today's words, also for old answers");
    assert.ok(Math.max(...publishes) < 3000, "no publish waited for the tool: " + publishes);

    times.sort((a, b) => a - b);
    const at = (share: number) => Math.round(times[Math.floor((times.length - 1) * share)]!);
    console.log([
      `${reports.length} reports and ${photos.length} photos in ${seconds.toFixed(1)} s.`,
      `${sent} uploads, ${repeated} of them twice at once, ${thrownAway} answers thrown away.`,
      `Answers after ${at(0.5)} ms (half), ${at(0.95)} ms (95 %), ${at(1)} ms (slowest).`,
      `Publishes took ${publishes.join(", ")} ms while the tool was reading.`,
      `The tables caught up ${caughtUp} s after it let go.`,
    ].join("\n"));
  } finally {
    await tool.end();
    await server.stop();
    await db.query(CLOSE_AGAIN);
  }
});
