// Anybody can send anything, and everything can go wrong. Whatever happens, the answer is a receipt or a plain sentence,
// nothing is spoiled by it, and neither an answer nor the log gives away a secret.
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashOf, isObject, newId, uuid } from "../../src/shared/text.ts";
import type { FormDoc, Item } from "../../src/shared/types.ts";
import type { Db } from "../../src/server/db/open.ts";
import { setting } from "../../src/server/db/settings.ts";
import { updateViews, viewProblem } from "../../src/server/db/views.ts";
import { logProblem } from "../../src/server/errors.ts";
import { routes } from "../../src/server/routes.ts";
import { attempt, itemByColumn, makeApp, Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";

/* ---------- what others send ---------- */

const ZERO = String.fromCharCode(0);
/** String() and the like throw at the last one, because it hides what every object can do. */
const NONSENSE: unknown[] = [null, 5, "", "x" + ZERO, "x".repeat(5000), [], [null], {}, { toString: null }];

/** Copies of x with nonsense in the place of one part each, at any depth. */
function* spoiled(x: unknown): Generator<unknown> {
  yield* NONSENSE;
  if (typeof x !== "object" || x === null) return;
  for (const [part, inner] of Object.entries(x))
    for (const bad of spoiled(inner)) yield Array.isArray(x) ? x.with(Number(part), bad) : { ...x, [part]: bad };
}

const ITEMS: Item[] = [
  { id: "q_rating1", type: "rating", label: "Drive", width: "half", column: "drive", set: { low: "Weak", extra: "Can’t tell" } },
  { id: "q_pick01", type: "choice", label: "Wheels", width: "full", options: [{ id: "o_tank", label: "Tank" }, { id: "o_swerve", label: "Swerve" }], set: {} },
];
const DOC: FormDoc = { kind: "form", title: "Small", about: "robot", pages: [{ id: "p_first", title: "First", big: false, items: ITEMS }] };

onBoth("nonsense in any part of a request ends with a sentence and never with a server error", async db => {
  const app = await makeApp(db), scout = await app.phone(), boss = await app.admin(), stranger = new Phone(app.app);
  const report = await app.report();
  await scout.send(report);
  const installation = uuid(), question = itemByColumn((await app.design("match")).live.doc as FormDoc, "auto_cycles").id;
  const held = { id: report.id, revision: 1, hash: "x", form: "x", version: "x", event: "x", match: null, team: null, seat: null };
  const days = { starts: "2027-02-20", ends: "2027-02-21" }, teams = [{ number: "1", name: "A" }];
  const matches = [{ key: "qm1", time: 5, red: ["1"], blue: ["2"] }], photo = { id: uuid(), report: report.id, sha256: "x" };
  const fix = { report: report.id, field: "answers." + question, value: 1, was: 0, reason: "", undone: false };
  const requests: [Phone, method: string, path: string, body: object][] = [
    [stranger, "POST", "/api/join", { code: await setting(db, "teamCode"), name: "Ann", installation }],
    [stranger, "POST", "/api/admin/open", { invite: "x.y", name: "Ann", installation }],
    [scout, "POST", "/api/hello", { app: "x", versions: ["v_1"], reports: [held], photos: [photo] }],
    [boss, "POST", "/api/admin/event", { key: "2027test" }],
    [boss, "PUT", "/api/admin/event", { key: "2027test", name: "A", ...days, practice: true, teams, matches }],
    [boss, "PUT", "/api/admin/settings", { event: "practice", seats: { red1: "Ann" }, teamCode: "old", exportKey: "old" }],
    [boss, "POST", "/api/admin/invites", { name: "Ann" }],
    [boss, "PUT", "/api/admin/fixes/" + uuid(), fix],
    [boss, "POST", "/api/admin/designs/match/publish", { doc: DOC, base: null, same: [{ key: "x", now: "x" }], note: "", edits: ["x"] }],
    [boss, "POST", "/api/admin/designs/match/edits", { edits: [{ id: "e_00000001", do: "add", home: "", after: null, value: DOC.pages[0] }] }],
    [boss, "POST", "/api/admin/designs", { doc: DOC }],
  ];
  for (const [who, method, path, body] of requests) await Promise.all([...spoiled(body)].map(async bad => {
    const answer = await who.call(method, path, bad), what = method + " " + path + " " + JSON.stringify(bad)?.slice(0, 200);
    assert.ok(answer.status < 500, what);
    assert.ok(answer.status === 200 || /^[A-Z].+\.$/.test(answer.body.error), what);
  }));
});

onBoth("a report or a version full of nonsense gets a receipt, and the good ones go on as before", async db => {
  const app = await makeApp(db), scout = await app.phone(), boss = await app.admin(), { live } = await app.design("match");
  const send = async (path: string, body: object, hash: string) => {
    const { status, body: receipt } = await scout.call("PUT", path, body);
    assert.deepEqual([status, receipt.id, receipt.hash], [200, path.split("/").at(-1), hash], JSON.stringify(body).slice(0, 300));
  };
  const { id: _, ...report } = await app.report(), { id: __, hash: ___, ...version } = { ...live, design: newId("d"), doc: DOC };
  await Promise.all([...spoiled(report)].map(async bad => {
    const id = uuid(), mine = isObject(bad) ? { ...bad, id } : bad, hash = await hashOf(mine);
    await send("/api/reports/" + id, { report: mine, hash }, hash);
  }));
  await Promise.all([...spoiled(version)].map(async bad => {
    const id = newId("v"), hash = await hashOf(isObject(bad) ? bad.doc : null);
    await send("/api/versions/" + id, { version: { ...(bad as object), id, hash } }, hash);
  }));

  assert.equal((await scout.send(await app.report())).body.aside, undefined);
  const { doc, base } = (await boss.call("GET", "/api/admin/designs/match")).body;
  assert.deepEqual((await attempt(boss, "match", { doc, base })).stops, []);
  await updateViews(db);
  assert.equal(await viewProblem(db), null);
  assert.equal((await boss.raw("GET", "/export/match.csv")).status, 200);
});

onBoth("a zero character in an address or in a cookie finds nothing, and that is all", async db => {
  const { admin, app } = await makeApp(db), boss = await admin(), stranger = new Phone(app);
  for (const [method, path] of [
    ["GET", "/api/admin/designs/%00"], ["POST", "/api/admin/designs/a%00/edits"], ["DELETE", "/api/admin/devices/%00"],
    ["PUT", "/api/reports/%00"], ["GET", "/export/match.csv?event=%00"], ["GET", "/export/%00.csv"],
  ] as const) assert.equal((await boss.call(method, path, method === "GET" ? undefined : {})).status, 404, method + " " + path);
  for (const cookie of ["device=%00.x", "device=d_1%00.x", "device=d_1.x%00", "device=%ED%A0%BD.x"]) {
    stranger.cookie = cookie;
    assert.equal((await stranger.call("GET", "/api/bundle")).status, 401, cookie);
  }
});

/* ---------- what goes wrong here ---------- */

/** Collects what would go into the log. */
async function logged(work: () => Promise<void>): Promise<string> {
  const lines: string[] = [], real = console.error;
  console.error = (...words: unknown[]) => void lines.push(words.map(String).join(" "));
  try {
    await work();
  } finally {
    console.error = real;
  }
  return lines.join("\n");
}

onBoth("when everything goes wrong, an answer is still one plain sentence", async db => {
  const { admin, data } = await makeApp(db);
  const boss = await admin();
  const broken = Object.assign(new Error("no space in C:\\srv\\data"), { detail: "token=geheim" });
  let calls = 0;
  const failing: Db = {
    ...db,
    query(sql, params) {
      if (sql.startsWith("select id, name, admin, installation, token")) return db.query(sql, params); // the admin is still known
      calls++;
      return Promise.reject(broken);
    },
    tx: () => { calls++; return Promise.reject(broken); },
  };
  const phone = new Phone(routes({
    db: failing, data, publicUrl: "https://scouting.test", tba: { base: "http://127.0.0.1:1", key: null }, build: "b", version: "1",
    room: async () => null, published: () => {},
  }));
  phone.cookie = boss.cookie;
  const id = uuid(), event = { key: "2027a", name: "A", starts: "2027-02-20", ends: "2027-02-20", teams: [], matches: [] };
  const addresses: [string, string, unknown?][] = [
    ["POST", "/api/join", { code: "x" }], ["GET", "/api/bundle"], ["POST", "/api/hello", {}], ["PUT", "/api/reports/" + id, {}],
    ["PUT", "/api/versions/v_1", {}], ["GET", "/api/admin/status"], ["PUT", "/api/admin/event", event],
    ["PUT", "/api/admin/settings", { seats: {} }], ["POST", "/api/admin/invites", { name: "x" }], ["DELETE", "/api/admin/devices/x"],
    ["GET", "/api/admin/designs/match"], ["POST", "/api/admin/designs/match/edits", { edits: [] }], ["POST", "/api/admin/designs/match/publish", {}],
    ["GET", "/export/match.csv"],
  ];
  const said = await logged(async () => {
    for (const [method, path, body] of addresses) {
      const answer = await phone.call(method, path, body);
      assert.deepEqual([answer.status, answer.body], [
        500, { error: "The server had a problem. Nothing on your phone is lost. Try again in a minute." },
      ], method + " " + path);
      assert.equal(answer.headers.get("x-powered-by"), null);
    }
    assert.deepEqual((await phone.call("GET", "/health")).body, { ok: false, version: "1", build: "b", database: false });
    assert.equal((await phone.call("GET", "/health")).status, 503);
  });
  assert.ok(calls >= addresses.length);
  assert.doesNotMatch(said, /geheim/, "PostgreSQL puts whole rows into the details of an error");
  assert.match(said, /GET \/api\/bundle: Error: no space/, "whoever runs the server can find the reason");
});

onBoth("when nothing can be stored any more, the server says that it is not well, and it does not try more often than every ten seconds", async db => {
  const { admin, data } = await makeApp(db), boss = await admin(), now = Date.now;
  let isFull = true, tries = 0;
  const query: Db["query"] = (sql, params) => {
    if (!sql.startsWith("insert into app.settings")) return db.query(sql, params);
    tries++;
    return isFull ? Promise.reject(new Error("No space left on device")) : db.query(sql, params);
  };
  const phone = new Phone(routes({
    db: { ...db, query }, data, publicUrl: "https://scouting.test", tba: { base: "", key: null }, build: "b", version: "1", room: async () => null, published: () => {},
  }));
  phone.cookie = boss.cookie;
  const health = async () => { const { status, body } = await phone.call("GET", "/health"); return [status, body.ok, body.database]; };
  await logged(async () => {
    for (let n = 0; n < 5; n++) assert.deepEqual(await health(), [503, false, true]);
    assert.equal(tries, 1);
    assert.equal((await phone.call("GET", "/api/admin/status")).body.canStore, false, "and Setup can say it");
  });
  isFull = false;
  try {
    Date.now = () => now() + 11_000;
    assert.deepEqual(await health(), [200, true, true]);
  } finally {
    Date.now = now;
  }
});

test("a problem is logged with its reason, but never with what an error carries besides", async () => {
  const reason = Object.assign(new TypeError("Invalid URL"), { input: "postgres://scout:geheim@db" }); // Node really does this
  const said = await logged(async () => logProblem("The backup", new Error("No answer", { cause: reason })));
  assert.match(said, /The backup: Error: No answer[^]*because of TypeError: Invalid URL/);
  assert.doesNotMatch(said, /geheim/);
});
