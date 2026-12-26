// The tables: in the database for outside tools, always in step with the forms and never in the way of a publish,
// and as a file for a spreadsheet.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReportFile, ReportLine, Status } from "../../src/shared/api.ts";
import { hashOf, uuid } from "../../src/shared/text.ts";
import type { FormDoc, Report } from "../../src/shared/types.ts";
import { openServer, type Db } from "../../src/server/db/open.ts";
import { updateViews } from "../../src/server/db/views.ts";
import { csvOf } from "../../src/server/tables.ts";
import { change, counter, fix, itemByColumn, makeApp, type Phone } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

const REAL = { event: "2027test" }; // the practice event does not appear in the tables

const columnsOf = async (db: Db, view: string) => (await db.query(`
  select column_name || ' ' || data_type as c from information_schema.columns
  where table_schema = 'public' and table_name = $1 order by ordinal_position`, [view])).map(r => r.c);
const problem = async (boss: Phone) => (await boss.call<Status>("GET", "/api/admin/status")).body.tables.problem;

/** Two tools with one reader: PGlite has a single connection, so it changes its role for a moment. */
async function asTools<T>(db: Db, work: (sql: Pick<Db, "query">) => Promise<T>): Promise<T> {
  return db.tx(async tx => {
    await tx.query("set local role tools");
    return work(tx);
  });
}

onBoth("every form has a table with the names, types and order that never change", async db => {
  await makeApp(db);
  const first = [
    "report_id text", "event text", "match text", "team text", "alliance text", "seat text", "scout text", "outcome text",
    "form_version integer", "saved_at timestamp with time zone", "received_at timestamp with time zone", "not_tapped text",
  ];
  assert.deepEqual(await columnsOf(db, "match_reports"), [
    ...first, "auto_cycles numeric", "teleop_cycles numeric", "breakdown boolean", "driver_rank numeric", "driver_rank_extra text",
    "defense_rank numeric", "defense_rank_extra text", "comments text",
  ]);
  assert.equal((await columnsOf(db, "pit_reports")).length, first.length + 34 + 2);
  assert.deepEqual((await columnsOf(db, "ranking_reports")).slice(-2), ["red text", "blue text"]);
});

onBoth("a report reads like on paper: today's words, real numbers, and the extra button in its own column", async db => {
  const app = await makeApp(db);
  const scout = await app.phone();
  const pit = (await app.design("pit")).live.doc as FormDoc;
  const java = itemByColumn(pit, "prog_lang").options![0]!.id;
  const match = await app.report({
    auto_cycles: 3, driver_rank: "na", defense_rank: 4, comments: "It's 100% \\ fast; \"really\"",
  }, { ...REAL, seat: "blue2" });
  match.untapped = [
    itemByColumn((await app.design("match")).live.doc as FormDoc, "teleop_cycles").id,
    itemByColumn((await app.design("match")).live.doc as FormDoc, "breakdown").id,
  ];
  await scout.send(match);
  await scout.send(await app.report({
    prog_lang: java, height: 41.5, shoot_type: "na", spare_parts: true, pic_robot_full: [uuid(), uuid()],
  }, { ...REAL, match: null, seat: null }, "pit"));
  await scout.send(await app.report({
    red: { "9973": { place: 2 }, "9971": { place: 1 }, "9972": { place: 1, out: true } }, blue: { "9980B": { place: null } },
  }, { ...REAL, team: null, seat: null }, "ranking"));
  const [m] = await db.query("select * from match_reports");
  const [p] = await db.query("select * from pit_reports");
  const [r] = await db.query("select * from ranking_reports");
  assert.deepEqual({ ...m, received_at: "" }, {
    report_id: match.id, event: "2027test", match: "qm1", team: "9971", alliance: "blue", seat: "blue2", scout: "Avery", outcome: "played",
    form_version: 1, saved_at: match.savedAt, received_at: "",
    not_tapped: "teleop_cycles breakdown", auto_cycles: 3, teleop_cycles: 0, breakdown: false, driver_rank: null,
    driver_rank_extra: "Can’t tell", defense_rank: 4, defense_rank_extra: null,
    comments: "It's 100% \\ fast; \"really\"",
  });
  assert.deepEqual([
    p!.prog_lang, p!.height, p!.shoot_type, p!.shoot_type_extra, p!.spare_parts, p!.bump, p!.alliance, p!.pic_robot_full.split(" ").length,
  ], ["Java", 41.5, null, "Not sure", true, null, null, 2]);
  assert.deepEqual([r!.red, r!.blue], ["1: 9971; 1: 9972 (out); 2: 9973", "?: 9980B"]);
});

onBoth("the table grows with the form: new columns at the end, retired ones stay, options follow their new words", async db => {
  const app = await makeApp(db), boss = await app.admin(), scout = await app.phone(), before = await columnsOf(db, "match_reports");
  await change(boss, "match", doc => {
    doc.pages[1].items = [
      counter("q_climb01", "Climb", {
        type: "choice", options: [{ id: "o_level1", label: "Level 1" }, { id: "o_level3", label: "Level 3" }], set: { many: true },
      }),
      ...doc.pages[1].items.slice(1),
    ];
  });
  await updateViews(db);
  assert.deepEqual(await columnsOf(db, "match_reports"), [...before, "climb text"]);
  await scout.send(await app.report({ climb: ["o_level3", "o_level1"], auto_cycles: 1 }, REAL));
  const climb = async () => (await db.query("select climb, driver_rank from match_reports"))[0];
  assert.deepEqual(await climb(), { climb: "Level 3; Level 1", driver_rank: null });
  await change(boss, "match", doc => {
    itemByColumn(doc, "climb").options![1]!.label = "Top' '; drop";
    itemByColumn(doc, "climb").set.extra = "Can’t tell";
  });
  await updateViews(db);
  assert.deepEqual(await climb(), { climb: "Top' '; drop; Level 1", driver_rank: null });
  assert.deepEqual(await columnsOf(db, "match_reports"), [...before, "climb text", "climb_extra text"]);
});

onBoth("practice, reports that are left out, answers that do not fit and robots that did not play spoil no average", async db => {
  const app = await makeApp(db);
  const boss = await app.admin();
  const scout = await app.phone();
  const good = await app.report({ auto_cycles: 4 }, REAL);
  const out = await app.report({ auto_cycles: 9 }, REAL);
  const absent = await app.report({}, { ...REAL, outcome: "no_show" });
  for (const report of [
    good, out, absent, await app.report({ auto_cycles: 5 }), await app.report({ auto_cycles: 2.5 }, REAL),
    await app.report({ auto_cycles: "seven" }, REAL),
  ]) await scout.send(report);
  await fix(boss, out, "counted", false, true);
  assert.deepEqual(
    (await db.query("select count(*) as reports, count(auto_cycles) as numbers, avg(auto_cycles) as average from match_reports"))[0],
    { reports: 4, numbers: 1, average: 4 },
  );
  assert.deepEqual(
    (await db.query("select outcome, auto_cycles, breakdown from match_reports where report_id = $1", [absent.id]))[0],
    { outcome: "did not play", auto_cycles: null, breakdown: null },
  );
});

onBoth("what a scout wrote about a robot that did not play stands in both tables, and nothing else counts for it", async db => {
  const app = await makeApp(db), boss = await app.admin(), scout = await app.phone();
  const absent = await app.report({ comments: "Battery fell out in the queue" }, { ...REAL, outcome: "no_show" });
  await scout.send(absent);
  assert.deepEqual(
    await db.query("select outcome, auto_cycles, comments from match_reports"),
    [{ outcome: "did not play", auto_cycles: null, comments: "Battery fell out in the queue" }],
  );
  const csv = await (await boss.raw("GET", "/export/match.csv?event=2027test")).text(), [, row] = csv.split("\r\n");
  const away = '"did not play"';
  assert.ok(row!.endsWith([away, away, away, away, away, '"Battery fell out in the queue"'].join(",")), row);
});

onBoth("outside tools can read the tables and nothing else", async db => {
  await makeApp(db);
  assert.deepEqual(await asTools(db, sql => sql.query("select count(*) as n from match_reports")), [{ n: 0 }]);
  for (const sql of [
    "select * from app.reports", "select * from app.devices", "select value from app.settings", "create table public.mine (id int)",
    "delete from match_reports", "update match_reports set team = '1'",
  ])
    await assert.rejects(asTools(db, tools => tools.query(sql)), /permission denied|cannot (delete from|update) view/, sql);
});

onServer("a tool that reads slowly never holds up a publish; the table follows later, and the status says why", async (db, url) => {
  const app = await makeApp(db);
  const boss = await app.admin();
  const scout = await app.phone();
  const tool = openServer(url, "Tableau");
  const before = await columnsOf(db, "match_reports");
  let letGo = () => {};
  const reading = tool.tx(async tx => {
    await tx.query("select * from match_reports");
    await new Promise<void>(done => { letGo = done; });
  });
  while (!(await db.query(
    "select 1 from pg_locks where relation = 'match_reports'::regclass and granted", [],
  )).length) await new Promise(done => setTimeout(done, 20));

  const start = performance.now();
  await change(boss, "match", doc => doc.pages[0].items.push(counter("q_fouls1", "Fouls")));
  assert.ok(performance.now() - start < 1500, "the publish did not wait");
  const sent = await app.report({ fouls: 2 }, REAL);
  assert.equal((await scout.send(sent)).status, 200, "and reports come in all the time");

  await updateViews(db);
  assert.match(
    (await problem(boss))!,
    /^The table match_reports still has the columns from before the last publish, because another program has it open\. It is tried/,
  );
  assert.deepEqual(await columnsOf(db, "match_reports"), before);
  letGo();
  await reading;
  await updateViews(db);
  assert.equal(await problem(boss), null);
  assert.deepEqual(await columnsOf(db, "match_reports"), [...before, "fouls numeric"]);
  assert.equal((await db.query("select fouls from match_reports"))[0]!.fouls, 2);
  await tool.close();
});

onBoth("a table that cannot be made for another reason is reported without details, and does not stop the others", async db => {
  const app = await makeApp(db), boss = await app.admin();
  await db.query("drop view match_reports; create table match_reports (id int); update app.designs set view_made = null");
  await updateViews(db);
  assert.match((await problem(boss))!, /^The table match_reports could not be updated\. The log of the server says why\./);
  await db.query("drop table match_reports");
  await updateViews(db);
  assert.equal(await problem(boss), null);
});

/* ---------- the file for a spreadsheet ---------- */

onBoth("the table for a spreadsheet has everything in today's words, in the order of play", async db => {
  const { admin, phone, report, design } = await makeApp(db);
  const boss = await admin();
  const scout = await phone();
  const doc = (await design("match")).live.doc as FormDoc;
  const late = await report({ auto_cycles: 1 }, { match: "qm10" });
  const early = await report({ auto_cycles: 2, driver_rank: "na", comments: '=1+1 "quick", clean' }, { match: "qm2" });
  const odd = await report({ auto_cycles: 2.5 }, { match: "qm3" }), out = await report({}, { match: "qm4" });
  early.untapped = [itemByColumn(doc, "breakdown").id];
  for (const r of [late, early, odd, out]) await scout.send(r);
  await fix(boss, out, "counted", false, true);
  const answer = await boss.raw("GET", "/export/match.csv?event=practice");
  const lines = new TextDecoder("utf-8", { ignoreBOM: true }).decode(await answer.arrayBuffer()).split("\r\n");
  assert.match(answer.headers.get("content-type")!, /^text\/csv/);
  assert.equal(answer.headers.get("content-disposition"), 'attachment; filename="match_practice.csv"');
  assert.equal(
    lines[0],
    String.fromCharCode(0xfeff) + '"event","match","team","alliance","seat","scout","outcome","form_version","saved_at","not_tapped",'
      + '"auto_cycles","teleop_cycles","breakdown","driver_rank","defense_rank","comments"',
  );
  assert.equal(
    lines[1],
    `"practice","qm2","9971","red","red1","Avery","played","1","${early.savedAt}","breakdown",`
      + `"2","0","No","Can’t tell","no answer","'=1+1 ""quick"", clean"`,
  );
  assert.match(lines[2]!, /"qm3".*"does not fit","0"/);
  assert.match(lines[3]!, /"qm10"/);
  assert.equal(lines.length, 5);
  assert.equal((await boss.raw("GET", "/export/match.csv")).status, 200, "the active event when none is named");
  for (const path of [
    "/export/nothing.csv", "/export/look.csv", "/export/match", "/export/match.csv.exe",
  ]) assert.equal((await boss.call("GET", path)).status, 404, path);
});

test("no text in a table can start a formula, whatever stands before it", () => {
  const empty = { event: "", match: null, team: null, seat: null, outcome: "played", savedAt: "", untapped: [], answers: {} };
  const row = { form_version: 1, problems: {} };
  const table = (scout: string) => csvOf([], [{ ...row, report: { ...empty, scout } as unknown as Report }], true);
  const wideSpace = String.fromCharCode(0xa0);
  for (const text of ["=1+1", "+1+1", "-1+1", "@SUM(1)", " =1+1", "\n=1+1", "\t=1+1", "\r\n =1+1", wideSpace + "=1+1", "-1.5.2-cmd"])
    assert.ok(table(text).includes('"\'' + text + '"'), JSON.stringify(text));
  for (const text of ["-5", "-0.5", "12", "Fast = good", "'=1"]) assert.ok(table(text).includes('"' + text + '"'), text);
});

/** The lines of the file, by the names of its columns. */
async function linesOf(boss: Phone, event: string): Promise<Record<string, string>[]> {
  const [head, ...lines] = (await (await boss.raw("GET", "/export/match.csv?event=" + event)).text()).trim().split("\r\n").map(line => line.slice(1, -1).split('","'));
  return lines.map(cells => Object.fromEntries(head!.map((name, n) => [name, cells[n]!])));
}

onBoth("every correction counts in the file as it does in the table for outside tools", async db => {
  const { admin, phone, report, design } = await makeApp(db), boss = await admin(), scout = await phone(), doc = (await design("match")).live.doc as FormDoc;
  const answer = (column: string) => `answers.${itemByColumn(doc, column).id}` as const, make = async (n: number, more: Partial<Report> = {}) => {
    const sent = await report({ auto_cycles: n, teleop_cycles: n, comments: "Number " + n }, { ...REAL, match: "qm" + n, team: String(9970 + n), ...more });
    sent.untapped = [itemByColumn(doc, "breakdown").id];
    await scout.send(sent);
    return sent;
  };
  for (const key of ["2027test", "2027next"]) await boss.call("PUT", "/api/admin/event", { key, name: key, starts: "2027-03-06", ends: "2027-03-07", teams: [], matches: [] });
  const [away, came, moved, wrong, emptied, left, back, undone] = [
    await make(1), await make(2, { outcome: "no_show" }), await make(3), await make(4), await make(5), await make(6), await make(7, { takenBack: true }), await make(8),
  ];
  await fix(boss, away, "outcome", "no_show", "played");
  await fix(boss, came, "outcome", "played", "no_show");
  await fix(boss, came, answer("auto_cycles"), 3, 2);
  await fix(boss, moved, "event", "2027next", "2027test");
  for (const [field, value, was] of [["match", "qm14", "qm4"], ["team", "9988", "9974"], ["seat", "blue2", "red1"], [answer("breakdown"), true, false]] as const) await fix(boss, wrong, field, value, was);
  await fix(boss, emptied, answer("teleop_cycles"), null, 5);
  await fix(boss, left, "counted", false, true);
  await fix(boss, back, "counted", true, false);
  for (const isUndone of [false, true]) await fix(boss, undone, "outcome", "no_show", "played", { id: "f_00000008", undone: isUndone });

  const seen = [];
  for (const event of ["2027test", "2027next"]) for (const line of await linesOf(boss, event)) {
    const [row] = await db.query("select * from match_reports where event = $1 and match = $2", [event, line.match]), empty = line.outcome === "played" ? "no answer" : "did not play";
    const cell = (name: string) => (row![name] === null ? empty : String(row![name]).replace("true", "Yes").replace("false", "No"));
    const same: Record<string, string> = Object.fromEntries([
      ...["event", "match", "team", "alliance", "seat", "scout", "outcome", "form_version", "saved_at", "comments"].map(name => [name, String(row![name])]),
      ...["auto_cycles", "teleop_cycles", "breakdown", "driver_rank", "defense_rank"].map(name => [name, cell(name)]), ["not_tapped", row!.not_tapped ?? ""],
    ]);
    assert.deepEqual(line, same, line.match);
    seen.push([line.event, line.match, line.team, line.outcome, line.auto_cycles, line.teleop_cycles].join(" "));
  }
  assert.deepEqual(seen, [
    "2027test qm1 9971 did not play did not play did not play", "2027test qm2 9972 played 3 2", "2027test qm5 9975 played 5 no answer", "2027test qm7 9977 played 7 7",
    "2027test qm8 9978 played 8 8", "2027test qm14 9988 played 4 4", "2027next qm3 9973 played 3 3",
  ]);
  assert.equal((await db.query("select from match_reports")).length, seen.length);
});

onBoth("the list, the page of a report and both tables have one time for it, that of the server, also when the clock of the phone is a day ahead", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone(), tomorrow = new Date(Date.now() + 26 * 3600_000).toISOString();
  const sent = await report({}, { ...REAL, savedAt: tomorrow });
  await scout.call("PUT", "/api/reports/" + sent.id, { report: sent, hash: await hashOf(sent), clock: tomorrow });
  const times = [
    (await boss.call<ReportLine[]>("GET", "/api/admin/reports?event=2027test")).body[0]!.savedAt, (await boss.call<ReportFile>("GET", "/api/admin/reports/" + sent.id)).body.savedAt,
    (await linesOf(boss, "2027test"))[0]!.saved_at!, (await db.query("select saved_at from match_reports"))[0]!.saved_at,
  ];
  assert.equal(new Set(times).size, 1, times.join());
  assert.ok(Math.abs(Date.parse(times[0]!) - Date.now()) < 60_000, times[0]);
});

onBoth("a link to a table works without signing in, hides who scouted, and can be ended", async db => {
  const { admin, phone, report, app } = await makeApp(db), boss = await admin(), scout = await phone();
  await scout.send(await report());
  const status = async () => (await boss.call<Status>("GET", "/api/admin/status")).body;
  assert.equal((await status()).links, false);
  const { exportKey } = (await boss.call<Status>("PUT", "/api/admin/settings", { exportKey: "new" })).body;
  const link = "/export/match.csv?event=practice&key=" + exportKey;
  assert.deepEqual([(await status()).exportKey, (await status()).links], [undefined, true], "shown only once");
  const open = async (path: string) => { const answer = await app.request(path); return [answer.status, await answer.text()] as const; };
  assert.equal((await open(link))[0], 200);
  assert.doesNotMatch((await open(link))[1], /Avery/);
  for (const key of ["", "x", exportKey + "x"]) assert.equal((await open("/export/match.csv?key=" + key))[0], 403, key);
  await boss.call("PUT", "/api/admin/settings", { exportKey: "off" });
  assert.equal((await status()).links, false);
  assert.equal((await open(link))[0], 403);
  assert.equal((await open("/export/match.csv?key="))[0], 403, "and no empty key opens a door that is closed");
});
