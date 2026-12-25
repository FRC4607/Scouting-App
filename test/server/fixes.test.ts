// Corrections lie beside a report and never over it.
import assert from "node:assert/strict";
import { uuid } from "../../src/shared/text.ts";
import type { FixField } from "../../src/shared/types.ts";
import { fix, makeApp, rowOf } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

onBoth("a fix lies beside the report, wins over it, and stays when the scout sends again", async db => {
  const { phone, report, admin } = await makeApp(db);
  const scout = await phone();
  const boss = await admin();
  const sent = await report({ auto_cycles: 3 }, { team: "9917" });
  await scout.send(sent);
  const made = await fix(boss, sent, "team", "9971", "9917");
  assert.deepEqual([made.status, made.body.value, made.body.by, made.body.undone], [200, "9971", "Sam", false]);
  await scout.send({ ...sent, revision: 2 });
  const stored = await rowOf(db, sent.id);
  assert.deepEqual([stored.sent.team, stored.team, stored.asks], ["9917", "9971", []]);
});

onBoth("the latest fix to arrive counts, an undone one does not, and the same one again changes nothing", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({}, { team: "1" });
  await scout.send(sent);
  const first = uuid(), second = uuid(), team = async () => (await rowOf(db, sent.id)).team;
  await fix(boss, sent, "team", "2", "1", { id: first });
  await fix(boss, sent, "team", "3", "1", { id: second });
  assert.equal(await team(), "3");
  const before = await rowOf(db, sent.id);
  await fix(boss, sent, "team", "2", "1", { id: first });
  assert.deepEqual(await rowOf(db, sent.id), before);
  await fix(boss, sent, "team", "3", "1", { id: second, undone: true });
  assert.equal(await team(), "2");
  await fix(boss, sent, "counted", false, true);
  assert.equal((await rowOf(db, sent.id)).counted, false);
});

onBoth("a correction stays with its report, also when somebody uses its id for another one", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), id = uuid();
  const [a, b] = [await report({}, { team: "1" }), await report({}, { team: "2", seat: "red2" })];
  await scout.send(a);
  await scout.send(b);
  await fix(boss, a, "team", "7", "1", { id });
  const before = [await rowOf(db, a.id), await rowOf(db, b.id), await db.query("select * from app.fixes")];
  const answer = await fix(boss, b, "team", "8", "2", { id, undone: true });
  assert.deepEqual([answer.status, answer.body.error], [409, "This correction belongs to another report. Reload the page and try again."]);
  assert.deepEqual([await rowOf(db, a.id), await rowOf(db, b.id), await db.query("select * from app.fixes")], before);
});

onBoth("a scout who changes an answer after it was fixed leaves the choice to a person", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({}, { team: "1" });
  await scout.send(sent);
  const { body } = await fix(boss, sent, "team", "2", "1");
  await scout.send({ ...sent, team: "5", revision: 2 });
  const stored = await rowOf(db, sent.id);
  assert.deepEqual([stored.team, stored.asks], ["2", [body.id]]);
});

onBoth("a fix that makes no sense is refused with a sentence", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report();
  assert.equal((await fix(boss, sent, "team", "2", "1")).status, 404);
  await scout.send(sent);
  for (const [field, value] of [
    ["scout", "x"], ["answers.__proto__", 1], ["team", 5], ["counted", "no"], ["", 1],
  ] as const) assert.equal((await fix(boss, sent, field as FixField, value, null)).status, 400, field);
  assert.equal((await db.query("select count(*) as n from app.fixes"))[0]!.n, 0);
});

onServer("fixes and new revisions of one report at the same moment end in a state that fits together", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({}, { team: "1" });
  await scout.send(sent);
  await Promise.all([
    ...Array.from({ length: 10 }, (_, n) => scout.send({ ...sent, revision: n + 2 })),
    ...Array.from({ length: 10 }, (_, n) => fix(boss, sent, "team", String(100 + n), "1")),
  ]);
  const stored = await rowOf(db, sent.id), [latest] = await db.query("select value from app.fixes order by place desc limit 1");
  assert.deepEqual([stored.revision, stored.team], [11, latest!.value]);
});
