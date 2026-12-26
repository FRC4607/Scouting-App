// What result screens get: what counts now, only what is new, and names only for admins.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { NewResults } from "../../src/shared/api.ts";
import { hashOf } from "../../src/shared/text.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { fix, held, itemByColumn, makeApp, rowOf, type Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";

const results = async (phone: Phone, after = 0, event = "practice") =>
  (await phone.call<NewResults>("GET", "/api/results?event=" + event + "&after=" + after)).body;

onBoth("a phone gets every report once, with its corrections, and again whenever something about it changes", async db => {
  const { phone, admin, report, design } = await makeApp(db), scout = await phone("Avery"), boss = await admin();
  const cycles = itemByColumn((await design("match")).live.doc as FormDoc, "teleop_cycles").id;
  const first = await report({ teleop_cycles: 7 }), second = await report({ teleop_cycles: 9 }, { match: "qm2", team: "9974" });
  await scout.send(first);
  await scout.send(second);
  const all = await results(scout);
  assert.deepEqual(all.rows.map(row => [row.id, row.match, row.team, row.answers[cycles], row.counted, row.scout]), [
    [first.id, "qm1", "9971", 7, true, ""], [second.id, "qm2", "9974", 9, true, ""],
  ]);
  assert.deepEqual(await results(scout, all.upTo), { rows: [], upTo: all.upTo, held: [], phones: [] });

  await fix(boss, first, ("answers." + cycles) as "team", 8, 7);
  const next = await results(scout, all.upTo);
  assert.deepEqual(next.rows.map(row => [row.id, row.answers[cycles]]), [[first.id, 8]]);
  await fix(boss, second, "counted", false, true);
  assert.deepEqual((await results(scout, next.upTo)).rows.map(row => [row.id, row.counted]), [[second.id, false]]);
  assert.deepEqual((await results(scout, 0, "2027other")).rows, []);
});

onBoth("an answer that does not fit reads as left empty and not as never asked", async db => {
  const { phone, report, design } = await makeApp(db), scout = await phone(), form = (await design("match")).live.doc as FormDoc;
  const cycles = itemByColumn(form, "teleop_cycles").id, auto = itemByColumn(form, "auto_cycles").id;
  await scout.send(await report({ teleop_cycles: 2.5, auto_cycles: 3 }));
  const { answers } = (await results(scout)).rows[0]!;
  assert.deepEqual([answers[cycles], answers[auto]], [null, 3]);
});

onBoth("the time of a report goes by the clock of the server, because phones can be hours off", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), ahead = 3 * 3600_000, sent = await report({}, { savedAt: new Date(Date.now() + ahead).toISOString() });
  await scout.call("PUT", "/api/reports/" + sent.id, { report: sent, hash: await hashOf(sent), clock: new Date(Date.now() + ahead).toISOString() });
  assert.ok(Math.abs(Date.parse((await results(scout)).rows[0]!.savedAt) - Date.now()) < 60_000);
});

onBoth("no report was saved after it had come, so one from a tablet whose clock had been a day ahead does not beat a later look at the robot", async db => {
  const { phone, report } = await makeApp(db), noor = await phone("Noor"), eli = await phone("Eli"), pit = { match: null, seat: null };
  const early = await report({ height: 30 }, { ...pit, savedAt: new Date(Date.now() + 24 * 3600_000).toISOString() }, "pit"); // the clock was right again when it was sent
  await noor.send(early);
  await eli.send(await report({ height: 28 }, pit, "pit"));
  const [first, second] = (await results(eli)).rows;
  assert.equal(first!.id, early.id);
  assert.ok(first!.savedAt < second!.savedAt, first!.savedAt + " and " + second!.savedAt);
});

onBoth("a report that was moved to another event leaves the first one on every phone that had it", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), first = await report(), before = await scout.send(first);
  assert.equal(before.status, 200);
  const { upTo } = await results(scout);
  await scout.send({ ...first, revision: 2, event: "2027other" });
  assert.deepEqual((await results(scout, upTo)).rows.map(({ id, counted }) => [id, counted]), [[first.id, false]]);
  assert.deepEqual((await results(scout, 0)).rows, [], "a new phone never hears of it here");
  assert.equal((await results(scout, 0, "2027other")).rows.length, 1);
});

onBoth("whatever one phone says that it holds, the results stay small for all others", async db => {
  const { phone, design } = await makeApp(db), mia = await phone("Mia"), form = (await design("match")).id, noise = () => randomBytes(140).toString("base64");
  const size = async () => JSON.stringify(await results(mia)).length, all = <T>(make: (n: number) => T) => Array.from({ length: 3000 }, (_, n) => make(n));
  for (const begun of [
    all(n => ({ id: "r_" + n, form, event: "practice", match: noise(), team: noise(), seat: noise() })), all(n => ({ id: "r_" + n, form: noise(), event: "practice", match: "qm" + n, team: "9971", seat: "red1" })),
    all(n => ({ id: "r_" + n, form, event: "practice", match: "qm" + n, team: "9971", seat: "red1" })),
  ]) {
    assert.equal((await (await phone("Avery")).call("POST", "/api/hello", { begun })).status, 200);
    assert.ok(await size() < 100_000, String(await size()));
  }
  assert.equal((await results(mia)).held.length, 500, "of what can be true some hundred are enough");
  for (let n = 0; n < 4; n++) await (await phone("Avery")).call("POST", "/api/hello", { begun: Array.from({ length: 500 }, (_, k) => ({ id: "r_" + n + "_" + k, form, event: "practice", match: "qm" + k, team: "9971", seat: "red1" })) });
  assert.equal((await results(mia)).held.length, 2000, "also from many phones that somebody has made up");
});

onBoth("a tablet with more reports than the others hear of still says which one somebody has begun on it", async db => {
  const { phone, design } = await makeApp(db), tablet = await phone("Tablet"), form = (await design("match")).id, one = { form, event: "practice", team: "9971", seat: "red1" };
  const reports = Array.from({ length: 600 }, (_, n) => ({ ...one, id: "r_" + n, match: "qm" + n, revision: 1, hash: "x", version: "v_1" }));
  await tablet.call("POST", "/api/hello", { reports, begun: [{ ...one, id: "r_begun_1", match: "qm601" }] });
  const { held: all } = await results(tablet);
  assert.deepEqual([all.length, all.filter(({ begun }) => begun).map(({ match }) => match)], [500, ["qm601"]]);
});

onBoth("answers to questions that no form has ever had stay in the report and go to nobody", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), one = await report({ auto_cycles: 2.5, teleop_cycles: 4 });
  const sent = { ...one, answers: { ...one.answers, ...Object.fromEntries(Array.from({ length: 28_000 }, () => [randomBytes(45).toString("base64"), 1])) } };
  assert.equal((await scout.send(sent)).body.aside, undefined);
  assert.deepEqual(Object.keys((await results(scout)).rows[0]!.answers).sort(), Object.keys(one.answers).sort());
  assert.equal(Object.keys((await rowOf(db, one.id)).sent.answers).length, 28_006);
});

onBoth("only admins see who has scouted and which phones hold something, but everybody sees what is still on a phone", async db => {
  const { phone, admin, report } = await makeApp(db), avery = await phone("Avery"), mia = await phone("Mia"), boss = await admin("Sam");
  const sent = await report(), waiting = await report({}, { match: "qm3", team: "9976", seat: "blue2" });
  await avery.send(sent);
  const { hash: _, revision: __, version: ___, ...begun } = { ...(await held(waiting)), id: "r_begun_1", match: "qm4" };
  const correcting = { ...begun, id: sent.id }; // it is here already, so nobody has to look for it
  await mia.call("POST", "/api/hello", { name: "Mia", reports: [await held(sent), await held(waiting)], photos: [], versions: [], begun: [begun, correcting] });
  const place = { form: waiting.form, match: "qm3", team: "9976", seat: "blue2", begun: false }, other = { ...place, match: "qm4", begun: true };
  const forMia = await results(mia), forSam = await results(boss);
  assert.deepEqual([forMia.held, forMia.phones, forMia.rows[0]!.scout], [[{ ...place, name: "" }, { ...other, name: "" }], [], ""]);
  assert.deepEqual([forSam.held, forSam.rows[0]!.scout], [[{ ...place, name: "Mia" }, { ...other, name: "Mia" }], "Avery"]);
  assert.deepEqual(forSam.phones.map(({ name, waiting, unfinished }) => [name, waiting, unfinished])[0], ["Mia", 1, 2]);
  assert.equal((await (await phone("Theo")).raw("GET", "/api/results?event=practice&after=x")).status, 400);
});
