// After a backup was put back, phones return the published versions that came after it. Whatever they send, it is kept,
// every phone gets a receipt, and nothing that is live or that outside tools read is spoiled by it.
import assert from "node:assert/strict";
import type { Bundle, DesignFile, Status, VersionReceipt } from "../../src/shared/api.ts";
import { readFormFile } from "../../src/shared/formfile.ts";
import { hashOf, newId } from "../../src/shared/text.ts";
import type { FormDoc, Version } from "../../src/shared/types.ts";
import { designBy, lastPublish, versionsOf } from "../../src/server/db/designs.ts";
import type { Db } from "../../src/server/db/open.ts";
import { updateViews, viewProblem } from "../../src/server/db/views.ts";
import { attempt, change, counter, itemByColumn, makeApp, publish, sealed, wish, type Phone } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

/** A version that was made from another one, by somebody who has only the team code. */
async function madeUp(live: Version, change: (doc: any) => void, more: Partial<Version> = {}): Promise<Version> {
  const doc = structuredClone(live.doc);
  change(doc);
  return { ...live, id: newId("v"), number: 2, doc, hash: await hashOf(doc), at: new Date().toISOString(), by: "Priya", ...more };
}
/** The same, published by this server before a backup was put back. A phone got it with its seal. */
async function lostFrom(db: Db, live: Version, change: (doc: any) => void, more: Partial<Version> = {}): Promise<Version> {
  return sealed(db, await madeUp(live, change, more));
}
const giveBack = async (scout: Phone, version: Version) =>
  (await scout.call<VersionReceipt>("PUT", "/api/versions/" + version.id, { version })).body;
const receiptOf = ({ id, hash }: Version): VersionReceipt => ({ id, hash });
const lacking = async (scout: Phone, ...versions: Version[]) =>
  (await scout.call("POST", "/api/hello", { versions: versions.map(v => v.id) })).body.lacks.versions;

onBoth("a lost version can be handed back, it is only kept, and its number may exist twice", async db => {
  const { admin, phone, design } = await makeApp(db), boss = await admin(), scout = await phone(), { live } = await design("match");
  // The new server has published its own version 2, and the name of the column is taken. The lost one was published later than that.
  const mine = await change(boss, "match", doc => doc.pages[0].items.push(counter("q_mine01", "Climb")));
  const lost = await lostFrom(db, live, doc => {
    doc.pages[0].items.push(counter("q_lost1", "Climb", { column: "climb" }));
    itemByColumn(doc, "driver_rank").label = "Driver talent";
  }, { at: new Date(Date.now() + 1000).toISOString() });

  assert.deepEqual(await giveBack(scout, lost), receiptOf(lost));
  assert.deepEqual(await giveBack(scout, lost), receiptOf(lost), "again changes nothing");
  const now = await design("match"), versions = await versionsOf(db, (await designBy(db, "slug", "match"))!);
  assert.equal(now.live.id, mine.id, "a phone can never publish");
  assert.deepEqual(versions.map(v => v.number), [1, 2, 2]);
  assert.deepEqual(now.asked.slice(-2).map(q => [q.id, q.column, q.until]), [["q_mine01", "climb", null], ["q_lost1", "climb_2", 1]]);
  assert.equal(now.asked.find(q => q.column === "driver_rank")!.label, "Driver rank", "today's words are those of the live version");
  assert.deepEqual(versions.find(v => v.id === lost.id)!.doc, lost.doc, "it is kept as it was");
});

onServer("many phones hand back the same version at once, with their reports close behind, and nothing is left half checked", async db => {
  const { phone, design, report } = await makeApp(db), { live } = await design("match");
  const phones = await Promise.all(Array.from({ length: 8 }, (_, n) => phone("Scout " + n)));
  for (const form of [live.design, "d_gone0000001"]) {
    const lost = await lostFrom(db, live, doc => doc.pages[0].items.push(counter("q_lost1", "Climb")), { design: form });
    await Promise.all(phones.map(async (scout, n) => {
      const mine = await report({}, { form, version: lost.id });
      mine.answers.q_lost1 = n;
      if (n % 2) await scout.send(mine); // this one is faster than its version
      assert.deepEqual(await giveBack(scout, lost), receiptOf(lost));
      assert.equal((await scout.send(mine)).status, 200);
    }));
    const rows = await db.query("select answers -> 'q_lost1' as given, problems from app.reports where version = $1 order by 1", [lost.id]);
    assert.deepEqual(rows, Array.from({ length: 8 }, (_, n) => ({ given: n, problems: {} })));
  }
});

onBoth("a version of a form nobody knows any more brings its form back, without offering it", async db => {
  const { phone, design } = await makeApp(db), scout = await phone(), { live } = await design("match");
  const lost = await lostFrom(db, live, doc => { doc.title = "Match"; }, { design: "d_lost00000001", number: 1 });
  assert.deepEqual(await giveBack(scout, lost), receiptOf(lost));
  assert.deepEqual((await db.query("select slug, live from app.designs where id = 'd_lost00000001'"))[0], { slug: "match_2", live: null });
  assert.equal((await scout.call<Bundle>("GET", "/api/bundle")).body.designs.length, 7);
});

onBoth("a version that is not what it says is set aside with a receipt, so the phone stops sending it", async db => {
  const { phone, design, admin } = await makeApp(db), scout = await phone(), { live } = await design("match");
  const other = await lostFrom(db, live, doc => { doc.title = "Something else"; });
  const cases: [string, Version][] = [
    ["another content under the same fingerprint", { ...other, hash: live.hash }],
    ["another content under an id that is taken", { ...other, id: live.id }],
    ["no document", { ...other, id: newId("v"), doc: { kind: "form" } as FormDoc }],
  ];
  for (const [what, version] of cases) {
    const { aside, ...receipt } = await giveBack(scout, version);
    assert.deepEqual(receipt, receiptOf(version), what);
    assert.match(aside!, /An admin has to look at it\.$/, what);
  }
  assert.deepEqual(await lacking(scout, ...cases.map(([, version]) => version)), []);
  assert.deepEqual((await design("match")).live, live);
  assert.equal((await (await admin()).call("GET", "/api/admin/status")).body.aside.length, 3);
});

onBoth("a version this server would never have published is set aside, and forms and tables go on as before", async db => {
  const app = await makeApp(db), scout = await app.phone(), boss = await app.admin(), early = { at: "2026-01-01T00:00:00.000Z" };
  const pit = (await app.design("pit")).live, before = [await app.design("match"), await app.design("pit")];
  const cases: [string, Version][] = [
    ["words that are no text", await lostFrom(db, pit, doc => { itemByColumn(doc, "shoot_type").set.extra = 5; }, early)],
    ["one answer or many, the other way round", await lostFrom(db, pit, doc => { itemByColumn(doc, "prog_lang").set.many = true; }, early)],
    ["another type of question", await lostFrom(db, pit, doc => Object.assign(itemByColumn(doc, "height"), { type: "text", set: {} }), early)],
    ["another subject", await lostFrom(db, pit, doc => { doc.about = "robot"; })],
    ["more questions than anybody can fill in", await lostFrom(db, pit, doc => {
      for (let n = 0; n < 1700; n++) doc.pages[0].items.push(counter("q_many" + n, "Many " + n));
    })],
  ];
  for (const [what, version] of cases) {
    const { aside, ...receipt } = await giveBack(scout, version);
    assert.deepEqual(receipt, receiptOf(version), what);
    assert.match(aside ?? "", /^(This server would not publish it\. .+|This has 1758 pages, questions and options, .+)\. An admin has to look at it\.$/, what);
  }
  assert.deepEqual([await app.design("match"), await app.design("pit")], before);
  assert.deepEqual((await attempt(boss, "pit", await wish(boss, "pit", () => {}))).stops, [], "the live form can still be published");
  await updateViews(db);
  assert.equal(await viewProblem(db), null);
  assert.deepEqual(await lacking(scout, ...cases.map(([, version]) => version)), []);
});

onBoth("a version from a server with a wrong clock is taken, and its time does no harm", async db => {
  const { phone, admin, design } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("look");
  for (const at of ["1800-01-01T00:00:00.000Z", "+275760-09-13T00:00:00.000Z", "-000001-01-01T00:00:00.000Z", "2090-01-01T00:00:00.000Z"]) {
    const version = await lostFrom(db, live, doc => { doc.app = "Look of " + at.slice(0, 8); }, { at });
    assert.deepEqual(await giveBack(scout, version), receiptOf(version), at);
  }
  assert.equal((await boss.call<DesignFile>("GET", "/api/admin/designs/look")).body.versions.length, 5);
  assert.ok(Date.parse((await lastPublish(db))!) <= Date.now(), "or a backup would be due every hour for the next years");
});

onBoth("whatever is wrong with a version, the phone gets a receipt and stops sending it", async db => {
  const { phone, admin, design } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("match");
  const zero = await lostFrom(db, live, doc => { doc.pages[0]["x" + String.fromCharCode(0)] = 1; });
  const long = await lostFrom(db, live, doc => { doc.pages[0]["x".repeat(100_000)] = 1; });
  for (const version of [zero, long]) assert.match((await giveBack(scout, version)).aside!, /missing, wrong or unknown/);
  for (const { why } of (await boss.call("GET", "/api/admin/status")).body.aside) assert.ok(why.length <= 300);
  await db.query(`
    create function app.fail() returns trigger language plpgsql as 'begin raise exception ''no'' using errcode = ''22P05''; end';
    create trigger fail before insert on app.design_versions for each statement execute function app.fail()`);
  const refused = await lostFrom(db, live, doc => { doc.title = "Fine"; });
  assert.equal((await giveBack(scout, refused)).aside, "The database could not store it. An admin has to look at it.");
});

onBoth("a phone with a damaged copy of a lost version does not keep the others from handing back the good one", async db => {
  const { phone, admin, design } = await makeApp(db), boss = await admin();
  const broken = await phone("Mia"), too = await phone("Sam"), whole = await phone("Theo");
  const lost = await lostFrom(db, (await design("match")).live, doc => doc.pages[0].items.push(counter("q_climb01", "Climb")));
  const damaged = { ...lost, doc: { ...lost.doc, title: "Other" } as FormDoc };
  for (const scout of [broken, too, broken]) assert.match((await giveBack(scout, damaged)).aside!, /does not fit its fingerprint/);
  assert.equal((await boss.call("GET", "/api/admin/status")).body.aside.length, 1, "for a person it is one thing");
  assert.deepEqual([await lacking(broken, lost), await lacking(too, lost), await lacking(whole, lost)], [[], [], [lost.id]]);
  assert.deepEqual(await giveBack(whole, lost), receiptOf(lost));
  assert.deepEqual(await lacking(whole, lost), []);
});

/* ---------- versions this server has not published ---------- */

const NOT_OURS = /^This server has not published version (2|999999999) of Match\. An admin has to look at it\.$/;
/** Everything that a made-up version could spoil for good. */
const lasting = async (db: Db) => [
  await db.query("select design, name from app.columns order by design, place"),
  await db.query("select id, number, by from app.design_versions order by id"),
  await db.query("select slug, live, asked from app.designs order by slug"),
];

onBoth("whoever has the team code cannot make up a version: no column, no form and no line in Setup comes of it", async db => {
  const { phone, admin, design } = await makeApp(db), scout = await phone("Kim"), boss = await admin(), { live } = await design("match");
  const before = await lasting(db), own = (doc: any) => { doc.pages[0].items.push(counter("q_kim001", "Kim was here")); };
  const real = await lostFrom(db, live, () => {}), many = (doc: any) => {
    for (let n = 0; n < 590; n++) doc.pages[1].items.push(counter("q_many" + n, "Many " + n));
  };
  const cases: [string, Version][] = [
    ["a question of his own", await madeUp(live, own)],
    ["a number that leaves none for the next version", await madeUp(live, own, { number: 999_999_999 })],
    ["so many questions that nobody can add another one", await madeUp(live, many)],
    ["a form of his own", await madeUp(live, own, { design: "d_kim000000001" })],
    ["the seal of another version", { ...(await madeUp(live, own)), seal: real.seal }],
    ["a real seal under another name", { ...(await lostFrom(db, live, own)), by: "Sam", note: "Tidied up" }],
  ];
  for (const [what, version] of cases) assert.match((await giveBack(scout, version)).aside!, NOT_OURS, what);
  assert.deepEqual(await lasting(db), before);
  assert.equal((await boss.call<DesignFile>("GET", "/api/admin/designs/match")).body.versions.length, 1);
  assert.equal((await change(boss, "match", doc => doc.pages[0].items.push(counter("q_fouls1", "Fouls")))).number, 2);
});

/** What a phone holds from a server that was set up like this one and is gone. No backup of it is left, so nobody knows its key. */
async function fromGoneServer(live: Version, change: (doc: any) => void = () => {}) {
  const version = { ...(await madeUp(live, change)), design: "d_gone00000001", seal: "0".repeat(64) };
  return { version, place: { form: version.design, version: version.id, event: "2027test" } };
}

onBoth("a new server takes the reports of the one that is gone when both began with the same forms", async db => {
  const { phone, admin, design, report } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("match");
  const { version, place } = await fromGoneServer(live);
  const early = await report({ auto_cycles: 4 }, place), late = await report({ auto_cycles: 6 }, place);
  await scout.send(early); // it can be faster than its version
  assert.deepEqual(await giveBack(scout, version), receiptOf(version));
  await scout.send(late);
  await updateViews(db);
  assert.deepEqual(await db.query("select auto_cycles as n, form_version as v from match_reports order by 1"), [{ n: 4, v: 1 }, { n: 6, v: 1 }]);
  assert.equal((await db.query("select id from app.designs")).length, 7, "no second form is there now");
  const { versions } = (await boss.call<DesignFile>("GET", "/api/admin/designs/match")).body;
  assert.equal(versions.length, 1, "for a person it is the same version");
  assert.equal((await boss.call<Status>("GET", "/api/admin/status")).body.designs[0]!.versions, 1);
});

onBoth("of one version some copies are taken, as many as there can be, and the editor and a publish read it once", async db => {
  const { phone, admin, design } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("match");
  const receipts: VersionReceipt[] = [];
  for (let n = 0; n < 21; n++) receipts.push(await giveBack(scout, (await fromGoneServer(live)).version));
  assert.deepEqual(receipts.map(({ aside }) => aside), [...Array.from({ length: 20 }, () => undefined), "This server has too many copies of it already. An admin has to look at it."]);
  assert.equal((await db.query("select count(*) as n from app.design_versions where hash = $1", [live.hash]))[0]!.n, 21);
  assert.deepEqual((await versionsOf(db, (await designBy(db, "slug", "match"))!)).map(({ id }) => id), [live.id]);
  const copy = "/api/admin/designs/match?version=" + receipts[3]!.id; // a file from the server that is gone names it
  assert.deepEqual((await boss.call<DesignFile>("GET", copy)).body.doc, live.doc);
});

onBoth("a form that only the phones still have goes live when an admin publishes it from their upload, and its reports get their places", async db => {
  const { phone, admin, design, report } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("match");
  const { version, place } = await fromGoneServer(live, doc => doc.pages[0].items.push(counter("q_climb01", "Climb", { column: "climb" })));
  const sent = await report({ auto_cycles: 4 }, place);
  sent.answers.q_climb01 = 2;
  await scout.send(sent);
  assert.match((await giveBack(scout, version)).aside!, NOT_OURS);

  const { aside } = (await boss.call<Status>("GET", "/api/admin/status")).body;
  const upload = new Uint8Array(await (await boss.raw("GET", "/api/admin/aside/" + aside[0]!.id)).arrayBuffer());
  const { doc } = readFormFile(upload); // what Setup does with the file that somebody has downloaded there
  const refused = await publish(boss, "match_2", { doc, base: null, same: [], note: "" }); // a form of its own, but this server began with the same questions
  assert.equal(refused.body.error, "Auto cycles and 5 more questions belong to the form Match. Open Match in the editor, then History and Open a file, and publish it there. "
    + "A second form like it begins as a copy, in Setup.", "and not a word about its title, because that leads nowhere");
  assert.equal((await publish(boss, "match", { doc, base: live.id, same: [], note: "" })).status, 200);
  await updateViews(db);
  assert.deepEqual(await db.query("select auto_cycles as n, climb from match_reports"), [{ n: 4, climb: 2 }]);
  assert.deepEqual((await boss.call<Status>("GET", "/api/admin/status")).body.aside, [], "nobody has to look at it any more");
  assert.deepEqual(await giveBack(scout, version), receiptOf(version));
});

onBoth("when only the phones have several versions of a form, each is published again, the lowest number first, and then all reports count", async db => {
  const { phone, admin, design, report } = await makeApp(db), scout = await phone(), boss = await admin(), { live } = await design("match");
  const second = await fromGoneServer(live, doc => doc.pages[0].items.push(counter("q_climb01", "Climb", { column: "climb" })));
  const third = await fromGoneServer(second.version, doc => doc.pages[0].items.push(counter("q_fouls1", "Fouls", { column: "fouls" })));
  third.version.number = 3;
  for (const { version, place } of [second, third]) {
    await scout.send(await report({ auto_cycles: version.number }, { ...place, match: "qm" + version.number }));
    await giveBack(scout, version);
  }
  const waiting = async () => (await boss.call<Status>("GET", "/api/admin/status")).body.aside, [newest, oldest] = await waiting();
  assert.deepEqual([oldest!.why, newest!.why], ["This server has not published version 2 of Match.", "This server has not published version 3 of Match."]);
  for (const { id } of [oldest!, newest!]) {
    const { doc } = readFormFile(new Uint8Array(await (await boss.raw("GET", "/api/admin/aside/" + id)).arrayBuffer()));
    assert.equal((await publish(boss, "match", { doc, base: (await design("match")).live.id, same: [], note: "" })).status, 200);
  }
  await updateViews(db);
  assert.deepEqual(await db.query("select auto_cycles as n, form_version as v from match_reports order by 1"), [{ n: 2, v: 2 }, { n: 3, v: 3 }]);
  assert.deepEqual([await waiting(), (await design("match")).live.number], [[], 3]);
});
