// Corrections lie beside a report and never over it.
import assert from "node:assert/strict";
import type { NewResults, ReportFile, ReportLine, Status } from "../../src/shared/api.ts";
import { uuid } from "../../src/shared/text.ts";
import type { FixField, FormDoc } from "../../src/shared/types.ts";
import { fix, itemByColumn, makeApp, rowOf } from "../help/app.ts";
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
    ["scout", "x"], ["answers.__proto__", 1], ["team", 5], ["team", ""], ["counted", "no"], ["", 1], ["seat", "red9"], ["outcome", "maybe"], ["event", null],
  ] as const) assert.equal((await fix(boss, sent, field as FixField, value, null)).status, 400, field);
  assert.equal((await fix(boss, sent, "event", "2027nowhere", "practice")).status, 404, "a report must not go where nobody finds it");
  assert.equal((await db.query("select count(*) as n from app.fixes"))[0]!.n, 0);
});

onBoth("a report that went to the wrong event moves to the right one and back, and every phone hears of it", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({ auto_cycles: 3 }), id = uuid();
  await boss.call("PUT", "/api/admin/event", { key: "2027test", name: "Test", starts: "2027-03-06", ends: "2027-03-07", teams: [], matches: [] });
  await scout.send(sent);
  const news = async (event: string, after: number) => {
    const { rows, upTo } = (await scout.call<NewResults>("GET", "/api/results?event=" + event + "&after=" + after)).body;
    return { upTo, rows: rows.map(row => [row.id === sent.id, row.counted]) };
  };
  const first = await news("practice", 0);
  assert.equal((await fix(boss, sent, "event", "2027test", "practice", { id })).status, 200);
  assert.deepEqual((await news("practice", first.upTo)).rows, [[true, false]], "a phone that had it there forgets it");
  const second = await news("2027test", 0);
  assert.deepEqual(second.rows, [[true, true]]);
  await fix(boss, sent, "event", "2027test", "practice", { id, undone: true });
  assert.deepEqual((await news("2027test", second.upTo)).rows, [[true, false]]);
  assert.deepEqual((await news("practice", first.upTo)).rows, [[true, true]]);
});

onBoth("an admin sees every report of an event, what is odd about it, and everything that ever happened to it", async db => {
  const { phone, report, admin, design } = await makeApp(db), scout = await phone("Avery"), boss = await admin("Sam"), { live } = await design("match");
  const cycles = itemByColumn(live.doc as FormDoc, "teleop_cycles").id, first = await report({ teleop_cycles: 7 }), wrong = await report({ teleop_cycles: 2.5 }, { match: "qm2", seat: "red2", team: "9972" });
  await scout.send(first);
  await scout.send(wrong);
  const { body: made } = await fix(boss, first, ("answers." + cycles) as FixField, 8, 7);
  await fix(boss, wrong, "counted", false, true);
  await scout.send({ ...first, revision: 2, answers: { ...first.answers, [cycles]: 9 } });

  const list = (await boss.call<ReportLine[]>("GET", "/api/admin/reports?event=practice")).body;
  const lines = list.map(({ id, counted, takenBack, fixes, unfit, asks }) => [id, counted, takenBack, fixes, unfit, asks]);
  assert.deepEqual(new Set(lines.map(line => line.join())), new Set([[first.id, true, false, 1, 0, 1].join(), [wrong.id, false, false, 1, 1, 0].join()]));
  assert.equal((await boss.call<Status>("GET", "/api/admin/status")).body.odd, 1, "one that does not count is nobody's concern");

  const file = (await boss.call<ReportFile>("GET", "/api/admin/reports/" + first.id)).body;
  assert.deepEqual([file.sent.answers[cycles], file.now.answers[cycles], file.earlier.map(report => report.answers[cycles])], [9, 8, [7]]);
  assert.deepEqual([file.version!.id, file.asks, file.fixes.map(({ id, by }) => [id, by])], [live.id, [made.id], [[made.id, "Sam"]]]);
  assert.equal((await boss.call("GET", "/api/admin/reports/" + uuid())).status, 404);
  for (const path of ["/api/admin/reports?event=practice", "/api/admin/reports/" + first.id]) assert.equal((await scout.call("GET", path)).status, 403);
});

onBoth("what was corrected twice is one correction in the list, and none when it was put back", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({}, { team: "1" }), first = uuid(), second = uuid();
  await scout.send(sent);
  const fixes = async () => (await boss.call<ReportLine[]>("GET", "/api/admin/reports?event=practice")).body[0]!.fixes;
  await fix(boss, sent, "team", "2", "1", { id: first });
  await fix(boss, sent, "team", "3", "1", { id: second });
  assert.equal(await fixes(), 1);
  await fix(boss, sent, "match", "qm2", "qm1");
  assert.equal(await fixes(), 2);
  for (const [id, team] of [[first, "2"], [second, "3"]] as const) await fix(boss, sent, "team", team, "1", { id, undone: true });
  assert.equal(await fixes(), 1);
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
