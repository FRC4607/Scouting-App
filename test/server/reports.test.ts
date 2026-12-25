// What happens to a scout's work on the server: nothing is refused, nothing is lost, nothing is counted twice.
import assert from "node:assert/strict";
import type { Bundle, Hello, Status } from "../../src/shared/api.ts";
import { hashOf, uuid } from "../../src/shared/text.ts";
import type { FormDoc, Item, Report } from "../../src/shared/types.ts";
import type { Db } from "../../src/server/db/open.ts";
import { handBack } from "../../src/server/db/publish.ts";
import { resultsOf } from "../../src/server/db/reports.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { change, counter, fix, held, itemByColumn, makeApp, rowOf, sealed, type Phone } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

const aside = (db: Db) => db.query("select what, key, why, convert_from(raw, 'UTF8') as raw from app.set_aside order by id");
const hello = (phone: Phone, more: Partial<Hello>) => phone.call("POST", "/api/hello", {
  app: "build1", name: "Avery", store: null, draws: [], versions: [], reports: [], photos: [], ...more,
});

onBoth("a report is stored as it was sent, and the receipt names id, revision and hash", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const sent = await report({ auto_cycles: 3, driver_rank: "na", comments: null });
  assert.deepEqual((await scout.send(sent)).body, { id: sent.id, revision: 1, hash: await hashOf(sent) });
  const stored = await rowOf(db, sent.id);
  assert.deepEqual(stored.sent, sent);
  assert.deepEqual(stored.answers, sent.answers);
  assert.deepEqual([
    stored.problems, stored.counted, stored.number, stored.match, stored.team, stored.seat,
  ], [{}, true, 1, "qm1", "9971", "red1"]);
});

onBoth("not asked, left empty, the extra button and zero stay four different things", async db => {
  const { phone, report, design } = await makeApp(db), scout = await phone(), doc = (await design("match")).live.doc as FormDoc;
  const id = (column: string) => itemByColumn(doc, column).id;
  const sent = await report({ auto_cycles: 0, driver_rank: "na", defense_rank: null });
  delete sent.answers[id("comments")];
  await scout.send(sent);
  const { answers } = await rowOf(db, sent.id);
  assert.equal(answers[id("auto_cycles")], 0);
  assert.equal(answers[id("driver_rank")], "na");
  assert.equal(answers[id("defense_rank")], null);
  assert.equal(id("defense_rank") in answers, true);
  assert.equal(id("comments") in answers, false);
});

onBoth("sending the same report again changes nothing at all", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const sent = await report({ auto_cycles: 3 });
  const first = await scout.send(sent);
  const before = await rowOf(db, sent.id);
  for (let n = 0; n < 3; n++) assert.deepEqual((await scout.send(sent)).body, first.body);
  assert.deepEqual(await rowOf(db, sent.id), before);
  assert.equal((await db.query("select counter from app.events where key = 'practice'"))[0]!.counter, 1);
});

onBoth("a correction by the scout replaces the report and keeps the copy it replaced", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const first = await report({ auto_cycles: 3 });
  const second = { ...first, revision: 2, team: "9972" };
  await scout.send(first);
  assert.equal((await scout.send(second)).body.revision, 2);
  const stored = await rowOf(db, first.id);
  assert.deepEqual([stored.sent.team, stored.team, stored.number], ["9972", "9972", 2]);
  assert.deepEqual(stored.earlier.map((e: { report: Report; hash: string }) => [e.report, e.hash]), [[first, await hashOf(first)]]);
  const again = { ...second, team: "9973" };
  assert.equal((await scout.send(again)).body.hash, await hashOf(again), "the same revision with another content counts too");
  assert.equal((await rowOf(db, first.id)).earlier.length, 2);
});

onBoth("an older revision that arrives late changes nothing, and the receipt says what the server holds", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const first = await report();
  const second = { ...first, revision: 2, team: "9972" };
  await scout.send(second);
  assert.deepEqual((await scout.send(first)).body, { id: first.id, revision: 2, hash: await hashOf(second) });
  assert.equal((await rowOf(db, first.id)).team, "9972");
});

onBoth("a repeat changes nothing, also when another copy of the same revision has come in between", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), first = await report({}, { team: "1" }), second = { ...first, team: "2" };
  await scout.send(first);
  await scout.send(second);
  const before = await rowOf(db, first.id);
  assert.deepEqual((await scout.send(first)).body, { id: first.id, revision: 1, hash: await hashOf(second) });
  assert.deepEqual(await rowOf(db, first.id), before, "or two phones with a copy of the same report would replace each other for ever");
});

onBoth("only the phone that made a report can replace it, and what another one sends is set aside", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone("Avery");
  const other = await phone("Mia");
  const mine = await report({ auto_cycles: 3 });
  await scout.send(mine);
  const theirs = { ...mine, revision: 9, team: "1" }, receipt = (await other.send(theirs)).body;
  assert.deepEqual(receipt, {
    id: mine.id, revision: 9, hash: await hashOf(theirs), aside: "Another phone made this report. An admin has to look at it.",
  });
  assert.deepEqual((await rowOf(db, mine.id)).sent, mine);
  const [kept] = await aside(db);
  assert.deepEqual([kept!.what, kept!.key, JSON.parse(kept!.raw).report.team], ["report", mine.id, "1"]);
  await other.send(theirs);
  assert.equal((await aside(db)).length, 1, "again changes nothing");
  assert.deepEqual((await hello(other, { reports: [await held(theirs)] })).body.lacks.reports, [], "it is not asked for again");
  assert.deepEqual((await hello(scout, { reports: [await held({ ...mine, revision: 2 })] })).body.lacks.reports, [mine.id]);
});

onBoth("a phone that joined again can still correct its reports", async db => {
  const { phone, report, admin } = await makeApp(db), scout = await phone(), first = await report(), boss = await admin();
  await scout.send(first);
  const { devices } = (await boss.call("GET", "/api/admin/status")).body;
  await boss.call("DELETE", "/api/admin/devices/" + devices.find((d: { name: string }) => d.name === "Avery").id);
  const back = await phone("Avery"); // a new cookie and a new place in the list
  assert.match((await back.send({ ...first, revision: 2 })).body.aside!, /Another phone/);
  const code = (await boss.call("GET", "/api/admin/status")).body.teamCode;
  await scout.call("POST", "/api/join", { code, name: "Avery", installation: scout.installation, sameName: true });
  assert.equal((await scout.send({ ...first, revision: 3 })).body.revision, 3);
});

onBoth("a damaged report is set aside with a receipt and never becomes a database error", async db => {
  const { phone, report } = await makeApp(db), scout = await phone();
  const damage: [string, object][] = [
    ["team", { team: 9980 }], ["match", { match: 14 }], ["seat", { seat: ["red1"] }], ["revision", { revision: 1.5 }],
    ["revision", { revision: 0 }], ["revision", { revision: 2 ** 40 }],
    ["event", { event: "" }], ["event", { event: null }], ["scout", { scout: null }], ["outcome", { outcome: "maybe" }],
    ["answers", { answers: [] }], ["untapped", { untapped: [1] }],
    ["form", { form: 5 }], ["version", { version: undefined }], ["event", { event: "x".repeat(5000) }], ["savedAt", { savedAt: 5 }],
  ];
  for (const [part, change] of damage) {
    const broken = { ...(await report()), ...change } as Report, hash = await hashOf(broken), { status, body } = await scout.send(broken);
    assert.deepEqual([status, body.id, body.hash, body.aside], [
      200, broken.id, hash, "The " + part + " of this report is damaged. An admin has to look at it.",
    ], part);
  }
  assert.equal((await db.query("select count(*) as n from app.reports"))[0]!.n, 0);
  assert.equal((await aside(db)).length, damage.length);
});

onBoth("an upload that is no report at all is kept byte for byte and gets a receipt", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), deep = "[".repeat(100_000) + "]".repeat(100_000);
  const bodies = [
    "", "{", "null", "[]", '{"report":null}', '{"report":{"id":1}}', '{"report":{"answers":' + deep + "}}",
    "<html>Sign in to the Wi-Fi</html>",
  ];
  for (const body of bodies) {
    const id = uuid(), answer = await scout.raw("PUT", "/api/reports/" + id, body), receipt = await answer.json();
    assert.deepEqual([
      answer.status, receipt.id, typeof receipt.hash, typeof receipt.aside,
    ], [200, id, "string", "string"], body.slice(0, 40));
  }
  assert.deepEqual((await aside(db)).map(a => a.raw), bodies);
  const wrongPlace = await report();
  assert.match(
    (await scout.call("PUT", "/api/reports/" + uuid(), { report: wrongPlace, hash: await hashOf(wrongPlace), clock: "" })).body.aside,
    /The id of this report is damaged/,
  );
  assert.equal((await scout.raw("PUT", "/api/reports/" + "x".repeat(300), "{}")).status, 404);
});

onBoth("an admin can look at an upload as it was sent, and what somebody has looked at leaves the list for everybody", async db => {
  const { phone, admin } = await makeApp(db), [avery, mia] = [await phone("Avery"), await phone("Mia")], [sam, priya] = [await admin("Sam"), await admin("Priya")];
  const listed = async () => ((await priya.call("GET", "/api/admin/status")).body as Status).aside;
  const id = uuid(), odd = "Größe: 12 … not JSON";
  await avery.raw("PUT", "/api/reports/" + id, odd);
  await avery.raw("PUT", "/api/reports/" + uuid(), "{}");
  const [newest, first] = await listed(), file = await sam.raw("GET", "/api/admin/aside/" + first!.id);
  assert.deepEqual([file.status, await file.text()], [200, odd]);
  assert.match(file.headers.get("content-disposition")!, /^attachment; filename="upload-\d+\.json"$/);
  for (const nothing of ["999", "x", "-1", "9".repeat(30)]) assert.equal((await sam.raw("GET", "/api/admin/aside/" + nothing)).status, 404, nothing);

  assert.equal((await sam.call("PUT", "/api/admin/aside", { upTo: "all" })).status, 400);
  await avery.raw("PUT", "/api/reports/" + uuid(), "[]"); // comes in while Sam is reading
  const { body } = await sam.call<Status>("PUT", "/api/admin/aside", { upTo: newest!.id });
  assert.deepEqual([body.aside.length, (await listed()).length], [1, 1]);
  await mia.raw("PUT", "/api/reports/" + id, odd); // the same once more from another phone is nothing new
  assert.equal((await listed()).length, 1);
  assert.equal((await aside(db)).length, 4, "the server keeps all of them");
});

onBoth("a report that changed on its way is set aside, because nobody can say what the scout meant", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const sent = await report({ auto_cycles: 3 });
  const hash = await hashOf({ ...sent, team: "9999" });
  assert.deepEqual((await scout.send(sent, hash)).body, {
    id: sent.id, revision: 1, hash, aside: "This report changed on the way to the server. An admin has to look at it.",
  });
  assert.equal((await db.query("select count(*) as n from app.reports"))[0]!.n, 0);
});

onBoth("half an emoji and zero characters cannot stop a report, and its hash is the one the phone knows", async db => {
  const { phone, report, design } = await makeApp(db);
  const scout = await phone();
  const half = String.fromCodePoint(0x1f916).slice(0, 1);
  const zero = String.fromCharCode(0);
  const sent = await report({ comments: "Fast" + half + zero + " robot", auto_cycles: 2 }, { scout: "Avery" + zero, team: "9971" + zero });
  assert.deepEqual((await scout.send(sent)).body, { id: sent.id, revision: 1, hash: await hashOf(sent) });
  const stored = await rowOf(db, sent.id), comments = itemByColumn((await design("match")).live.doc as FormDoc, "comments").id;
  assert.equal(stored.scout, "Avery");
  assert.equal(stored.team, "9971");
  assert.match(stored.answers[comments], /^Fast. robot$/u);
  assert.deepEqual((await hello(scout, { reports: [await held(sent)] })).body.lacks.reports, []);
});

onBoth("an answer that does not fit is kept and flagged, and the others still count", async db => {
  const { phone, report, design, admin } = await makeApp(db);
  const scout = await phone();
  const doc = (await design("match")).live.doc as FormDoc;
  const id = (column: string) => itemByColumn(doc, column).id;
  const sent = await report({ auto_cycles: 2.5, teleop_cycles: 7, driver_rank: 9, comments: { "9971": null } as never });
  sent.answers.q_unknown = "?";
  assert.equal((await scout.send(sent)).body.aside, undefined);
  const stored = await rowOf(db, sent.id);
  assert.deepEqual(stored.sent, sent);
  assert.deepEqual(Object.keys(stored.problems).sort(), [id("auto_cycles"), id("driver_rank"), id("comments"), "q_unknown"].sort());
  assert.deepEqual(stored.answers, { [id("teleop_cycles")]: 7, [id("breakdown")]: false, [id("defense_rank")]: null });
  await fix(await admin(), sent, `answers.${id("auto_cycles")}`, 2, 2.5);
  const fixed = await rowOf(db, sent.id);
  assert.equal(fixed.answers[id("auto_cycles")], 2);
  assert.equal(id("auto_cycles") in fixed.problems, false, "a correction takes the flag away");
});

onBoth("a question called __proto__ or constructor is flagged like any other that is not on the form", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), plain = await report({ auto_cycles: 4 });
  const text = JSON.stringify(plain).replace('"answers":{', '"answers":{"__proto__":{"q_1":5},"constructor":6,');
  const sent = JSON.parse(text) as Report, body = '{"report":' + text + ',"hash":"' + (await hashOf(sent)) + '","clock":""}';
  const answer = await scout.raw("PUT", "/api/reports/" + sent.id, body);
  assert.equal((await answer.json()).aside, undefined);
  const stored = await rowOf(db, sent.id);
  assert.deepEqual(Object.keys(stored.sent.answers).sort(), Object.keys(sent.answers).sort(), "kept as it was sent");
  assert.deepEqual(Object.keys(stored.problems).sort(), ["__proto__", "constructor"]);
  assert.deepEqual(Object.keys(stored.answers).sort(), Object.keys(plain.answers).sort());
});

onBoth("a seat nobody knows is flagged and does not put the robot into an alliance", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), sent = await report({}, { seat: "red4" as never });
  assert.equal((await scout.send(sent)).body.aside, undefined);
  const stored = await rowOf(db, sent.id);
  assert.deepEqual([stored.sent.seat, stored.seat, stored.problems], ["red4", null, { "report.seat": "There is no seat red4" }]);
});

onBoth("a report is accepted for every version that was ever published, also when the form is put away", async db => {
  const { phone, report, admin, design } = await makeApp(db);
  const scout = await phone();
  const boss = await admin();
  const old = await report({ defense_rank: 5, auto_cycles: 1 });
  const { live } = await design("match");
  await change(boss, "match", doc => { doc.pages[1].items = doc.pages[1].items.filter((i: Item) => i.column !== "defense_rank"); });
  assert.equal((await scout.send(old)).body.aside, undefined);
  await db.query("update app.designs set put_away = true where slug = 'match'");
  assert.equal((await scout.call("GET", "/api/bundle")).body.designs.some((d: { slug: string }) => d.slug === "match"), false);
  const late = { ...old, id: uuid() };
  await scout.send(late);
  for (const { id } of [old, late]) {
    const stored = await rowOf(db, id);
    assert.deepEqual([stored.problems, stored.version], [{}, live.id]);
    assert.equal(stored.answers[itemByColumn(live.doc as FormDoc, "defense_rank").id], 5);
  }
});

onBoth("a report of a version this server lost is kept, and checked in full when the version comes back", async db => {
  const { phone, report, design } = await makeApp(db);
  const scout = await phone();
  const { live } = await design("match");
  const doc = structuredClone(live.doc) as FormDoc;
  doc.pages[0]!.items.push(counter("q_climb01", "Climb", { column: "climb" }));
  const version = { ...live, id: "v_lost00000001", number: 2, doc, hash: await hashOf(doc), at: new Date().toISOString() };
  const sent = await report({ auto_cycles: 4 }, { version: version.id });
  sent.answers.q_climb01 = 2;
  assert.equal((await scout.send(sent)).body.aside, undefined);
  assert.equal((await rowOf(db, sent.id)).answers[itemByColumn(doc, "auto_cycles").id], 4, "what the live version knows counts already");
  assert.deepEqual((await hello(scout, { versions: [version.id, live.id] })).body.lacks.versions, [version.id]);
  assert.deepEqual(Object.keys((await rowOf(db, sent.id)).problems), ["q_climb01"]);
  assert.equal(await handBack(db, await sealed(db, version), "Avery"), null);
  const stored = await rowOf(db, sent.id);
  assert.deepEqual([stored.problems, stored.answers.q_climb01, stored.number], [{}, 2, 2], "and whoever asks for news gets it again");
});

onBoth("the version decides which form a report belongs to, because only it says what the answers mean", async db => {
  const { phone, report, design } = await makeApp(db);
  const scout = await phone();
  const pit = await design("pit");
  const sent = await report({ auto_cycles: 3 }, { form: pit.id });
  await scout.send(sent);
  const stored = await rowOf(db, sent.id);
  assert.deepEqual([stored.sent.form, stored.form, stored.problems], [pit.id, (await design("match")).id, {}]);
});

onBoth("every phone hears what has a report from any phone, at the active event and as long as the report counts", async db => {
  const { phone, admin, report, design } = await makeApp(db), avery = await phone("Avery"), mia = await phone("Mia");
  const [match, pit, ranking] = await Promise.all(["match", "pit", "ranking"].map(async slug => (await design(slug)).id)) as [string, string, string];
  const about = (team: string, more: Partial<Report> = {}) => report({}, { team, match: null, seat: null, ...more }, "pit");
  const heard = async () => ((await mia.call("GET", "/api/bundle")).body as Bundle).reported;
  assert.deepEqual(await heard(), {});
  const wrong = await about("9975");
  for (const sent of [
    await about("9974"), await about("9972"), wrong, await about("9973", { event: "2026other" }), await report({}, { match: "qm14", seat: "red2" }),
    await report({}, { match: "qm14", team: null, seat: null }, "ranking"),
  ]) await avery.send(sent);
  await mia.send(await about("9974"));
  await fix(await admin(), wrong, "counted", false, true);
  assert.deepEqual(await heard(), { [match]: ["qm14 red2"], [pit]: ["9972", "9974"], [ranking]: ["qm14"] });
  await saveSetting(db, "event", null);
  assert.deepEqual(await heard(), {});
});

onBoth("a report that its scout takes back is kept and does not count, and an admin has the last word", async db => {
  const { phone, report, admin, design } = await makeApp(db), scout = await phone(), boss = await admin(), sent = await report({ auto_cycles: 3 });
  const counts = async () => (await rowOf(db, sent.id)).counted, reported = async () => (await scout.call("GET", "/api/bundle")).body.reported;
  await scout.send(sent);
  const back = { ...sent, revision: 2, takenBack: true } as const;
  assert.equal((await scout.send(back)).body.aside, undefined);
  assert.deepEqual([await counts(), (await rowOf(db, sent.id)).answers, await reported()], [false, sent.answers, {}]);
  await fix(boss, sent, "counted", true, false);
  assert.equal(await counts(), true);
  await fix(boss, sent, "counted", false, true);
  await scout.send({ ...sent, revision: 3 });
  assert.equal(await counts(), false, "what an admin has said stays");
  const other = await report({}, { seat: "red2" });
  await scout.send({ ...other, takenBack: true });
  await scout.send({ ...other, revision: 2 });
  assert.equal((await rowOf(db, other.id)).counted, true, "saved once more, it counts");
  assert.deepEqual(await reported(), { [(await design("match")).id]: ["qm1 red2"] });
  const odd = await scout.send({ ...(await report()), takenBack: "yes" as unknown as true });
  assert.match(odd.body.aside!, /^The takenBack of this report is damaged\./);
});

onBoth("a report for an event and a form nobody knows is kept all the same", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const sent = await report({}, { event: "2031new", form: "d_gone", version: "v_gone" });
  assert.deepEqual((await scout.send(sent)).body, { id: sent.id, revision: 1, hash: await hashOf(sent) });
  assert.deepEqual((await rowOf(db, sent.id)).sent, sent);
});

onBoth("everything after a number is everything that changed since", async db => {
  const { phone, report, admin, design } = await makeApp(db);
  const scout = await phone();
  const boss = await admin();
  const form = (await design("match")).id;
  const [a, b] = [await report(), await report({}, { seat: "red2" })];
  await scout.send(a);
  await scout.send(b);
  const seen = await resultsOf(db, "practice", form);
  assert.deepEqual(seen.map(r => [r.number, r.report.id]), [[1, a.id], [2, b.id]]);
  assert.deepEqual(await resultsOf(db, "practice", form, 2), []);
  await fix(boss, a, "counted", false, true);
  assert.deepEqual((await resultsOf(db, "practice", form, 2)).map(r => [r.number, r.report.id, r.counted]), [[3, a.id, false]]);
});

onServer("a reader who asks again and again never misses a report while many phones send", async db => {
  const { phone, report, design } = await makeApp(db);
  const phones = await Promise.all(Array.from({ length: 7 }, (_, n) => phone("Scout " + n)));
  const form = (await design("match")).id;
  const seen = new Set<string>();
  let last = 0, sending = true;
  const look = async () => {
    for (const r of await resultsOf(db, "practice", form, last)) {
      seen.add(r.report.id);
      last = r.number;
    }
  };
  const reader = (async () => { while (sending) await look(); await look(); })();
  await Promise.all(phones.map(async scout => { for (let n = 0; n < 30; n++) await scout.send(await report({ auto_cycles: n % 9 })); }));
  sending = false;
  await reader;
  assert.equal(seen.size, 210);
  assert.equal(last, 210);
});

onServer("the same report sent several times at once is stored once", async db => {
  const { phone, report } = await makeApp(db);
  const scout = await phone();
  const sent = await report();
  const answers = await Promise.all(Array.from({ length: 8 }, () => scout.send(sent)));
  for (const { body } of answers) assert.deepEqual(body, { id: sent.id, revision: 1, hash: await hashOf(sent) });
  assert.deepEqual(
    (await db.query("select count(*) as reports, (select counter from app.events where key = 'practice') as counter from app.reports"))[0],
    { reports: 1, counter: 1 },
  );
});

onBoth("something the database cannot take is set aside instead of being sent for ever", async db => {
  const { phone, report } = await makeApp(db), scout = await phone(), sent = await report();
  await db.query(`
    create function app.fail() returns trigger language plpgsql as 'begin raise exception ''no'' using errcode = ''22P05''; end';
    create trigger fail before insert on app.reports for each statement execute function app.fail()`);
  assert.equal((await scout.send(sent)).body.aside, "The database could not store it. An admin has to look at it.");
  await db.query("create or replace function app.fail() returns trigger language plpgsql as 'begin raise exception ''no''; end'");
  assert.equal((await scout.send(await report())).status, 500, "any other trouble is one for later");
});
