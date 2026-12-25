// The two databases must look the same from above, and the steps that build the tables must be safe to repeat.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { openEmbedded, openServer, waitUntilReady } from "../../src/server/db/open.ts";
import { runSteps, STEPS } from "../../src/server/db/steps.ts";
import { tempFolder } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

onBoth("numbers come back as numbers, times as ISO text and days as they were written", async db => {
  const [row] = await db.query(`
    select 5::int8 as big, 1.25::numeric as exact, 7 as small, date '2027-02-20' as day, true as yes, null as nothing,
    timestamptz '2027-02-20 03:04:05.678-06' as time, '{"a":[1,null]}'::jsonb as json, count(*) as count from pg_class where false`);
  assert.deepEqual(row, {
    big: 5, exact: 1.25, small: 7, day: "2027-02-20", yes: true, nothing: null, time: "2027-02-20T09:04:05.678Z", json: { a: [1, null] },
    count: 0,
  });
});

onBoth("lists, JSON and bytes can be handed to a query", async db => {
  const [row] = await db.query(
    "select $1::text[] as list, $2::jsonb as json, $3::bytea as bytes, 'b' = any($1::text[]) as has",
    [["a", "b"], JSON.stringify("text"), new Uint8Array([0, 255])],
  );
  assert.deepEqual({ ...row, bytes: [...row!.bytes] }, { list: ["a", "b"], json: "text", bytes: [0, 255], has: true });
});

onBoth("a transaction that fails leaves nothing behind", async db => {
  await assert.rejects(db.tx(async tx => {
    await tx.query("insert into app.settings (key, value) values ('a', '1')");
    throw new Error("stop");
  }), /stop/);
  assert.deepEqual(await db.query("select * from app.settings where key = 'a'"), []);
  await db.tx(tx => tx.query("insert into app.settings (key, value) values ('a', '2')"));
  assert.equal((await db.query("select value from app.settings where key = 'a'"))[0]!.value, 2);
});

onServer("a transaction nobody could commit is an error, never a quiet success", async db => {
  await assert.rejects(db.tx(async tx => {
    await tx.query("insert into app.settings (key, value) values ('a', '1')");
    await tx.query("select 1 / 0").catch(() => {}); // from here on PostgreSQL will not commit
  }), /undid the transaction/);
});

onServer("a connection that breaks in the middle of a transaction fails that one and nothing else", async db => {
  await assert.rejects(db.tx(async tx => {
    const [me] = await tx.query("select pg_backend_pid() as pid");
    await db.query("select pg_terminate_backend($1)", [me!.pid]);
    await new Promise(done => setTimeout(done, 200)); // the news arrives while no query is running
    await tx.query("select 1");
  }));
  assert.equal((await db.query("select 1 as one"))[0]!.one, 1);
});

onBoth("the steps can run again and then change nothing", async db => {
  await db.query("insert into app.settings (key, value) values ('mark', '1')");
  await runSteps(db);
  assert.equal((await db.query("select value from app.settings where key = 'step'"))[0]!.value, STEPS.length);
  assert.equal((await db.query("select value from app.settings where key = 'mark'"))[0]!.value, 1);
});

onBoth("a step that fails changes nothing, also not what the steps before it did", async db => {
  await assert.rejects(runSteps(db, [...STEPS, "create table app.extra (id int)", "select nonsense"]));
  assert.equal((await db.query("select to_regclass('app.extra') is null as gone"))[0]!.gone, true);
  assert.equal((await db.query("select value from app.settings where key = 'step'"))[0]!.value, STEPS.length);
});

onBoth("the release before still works on a newer database", async db => {
  await runSteps(db, [...STEPS, "alter table app.reports add column later text"]);
  await runSteps(db);
  assert.equal((await db.query("select value from app.settings where key = 'step'"))[0]!.value, STEPS.length + 1);
});

test("steps only add", () => {
  for (const sql of STEPS) assert.doesNotMatch(sql, /\b(drop|rename|alter column|set not null|delete from|update app)\b/i);
  // The release before does not know a new column, so it cannot fill it.
  for (const [column] of STEPS.slice(1).join(";").matchAll(/add column[^,;]*not null[^,;]*/gi)) assert.match(column, /default/i, column);
});

onServer("two servers that start at the same time build the tables once", async (_, url) => {
  const [a, b] = [openServer(url), openServer(url)];
  await a.query("drop schema app cascade");
  await Promise.all([runSteps(a), runSteps(b)]);
  assert.equal((await a.query("select value from app.settings where key = 'step'"))[0]!.value, STEPS.length);
  await Promise.all([a.close(), b.close()]);
});

onBoth("a published version never changes, whatever asks for it", async db => {
  await db.query("insert into app.designs (id, slug, kind, position) values ('d', 'match', 'form', 1)");
  await db.query(`insert into app.design_versions (id, design, number, doc, hash, needs, note, by)
    values ('v', 'd', 1, '{}', '', '[]', '', '')`);
  for (const sql of [
    "update app.design_versions set note = 'x'", "delete from app.design_versions", "truncate app.design_versions",
    "truncate app.designs cascade",
  ]) {
    await assert.rejects(db.query(sql), /never changes/, sql);
  }
  assert.equal((await db.query("select note from app.design_versions"))[0]!.note, "");
});

test("a second process cannot open the development database, and a crashed one does not block it", async () => {
  const data = join(tempFolder(), "db"), first = await openEmbedded(data);
  await assert.rejects(openEmbedded(data), /Stop it first/);
  await first.query("create table kept (id int)");
  await first.close();
  assert.equal(existsSync(data + ".lock"), false);
  writeFileSync(data + ".lock", "999999999"); // left behind by a process that crashed
  const again = await openEmbedded(data);
  assert.equal((await again.query("select to_regclass('kept') is not null as there"))[0]!.there, true);
  await again.close();
});

onServer("a wrong password for the database is explained without repeating it", async (_, url) => {
  const address = new URL(url);
  const wrong = (change: Partial<URL>) => openServer(Object.assign(new URL(address), change).href);
  for (const [db, sentence] of [
    [wrong({ password: "geheim" }), /does not accept the user or the password in DATABASE_URL/],
    [wrong({ pathname: "/no_such_database" }), /named in DATABASE_URL does not exist/],
  ] as const) {
    await assert.rejects(waitUntilReady(db, 1), (e: Error) => sentence.test(e.message) && !/geheim/.test(e.message + e.stack));
    await db.close();
  }
  const nobody = openServer("postgres://scout:geheim@127.0.0.1:1/x");
  await assert.rejects(
    waitUntilReady(nobody, 0), (e: Error) => /does not answer\. Check that it runs/.test(e.message) && !/geheim/.test(e.message + e.stack),
  );
  await nobody.close();
});
