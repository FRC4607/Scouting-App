// Publishing: all or nothing, checked again on the server, and nothing that was ever published gets lost.
import assert from "node:assert/strict";
import type { Bundle, DesignFile, Status } from "../../src/shared/api.ts";
import { hashOf } from "../../src/shared/text.ts";
import type { FormDoc, Item, LookDoc, PageDoc, Version } from "../../src/shared/types.ts";
import { designBy, versionsOf } from "../../src/server/db/designs.ts";
import type { Db } from "../../src/server/db/open.ts";
import { updateViews, viewProblem } from "../../src/server/db/views.ts";
import { firstStart } from "../../src/server/start.ts";
import { attempt, change, counter, itemByColumn, makeApp, publish, wish, type Phone, type TestApp } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

const versions = async ({ db }: TestApp, slug: string) => versionsOf(db, (await designBy(db, "slug", slug))!);

onBoth("the first start publishes the forms, the look and the result screens, and a second start changes nothing", async db => {
  const { phone } = await makeApp(db), bundle = (await (await phone()).call<Bundle>("GET", "/api/bundle")).body;
  assert.deepEqual(bundle.designs.map(d => [d.slug, d.kind, d.position, d.live.number]), [
    ["match", "form", 1, 1], ["pit", "form", 2, 1], ["ranking", "form", 3, 1], ["look", "look", 4, 1],
    ["teams", "page", 5, 1], ["board", "page", 6, 1], ["picklist", "page", 7, 1], ["planner", "page", 8, 1], ["team", "page", 9, 1],
  ]);
  for (const { live } of bundle.designs) assert.equal(live.hash, await hashOf(live.doc));
  assert.deepEqual(bundle.designs.map(d => d.asked.length), [6, 34, 2, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(bundle.designs[0]!.live.needs, ["counter", "rating", "text", "yesno"]);
  assert.deepEqual([
    bundle.event!.key, bundle.event!.teams.length, bundle.event!.matches.length, bundle.event!.practice,
  ], ["practice", 18, 27, true]);
  assert.ok(bundle.event!.matches.every(m => m.time === null && new Set([...m.red, ...m.blue]).size === 6));
  const again = await makeApp(db);
  assert.equal((await (await again.phone()).call<Bundle>("GET", "/api/bundle")).body.store, bundle.store);
  assert.equal((await db.query("select count(*) as n from app.design_versions"))[0]!.n, 9);
});

/** As if the release before had left this database. It had no result screens. */
const withoutScreens = (db: Db) => db.query(`alter table app.design_versions disable trigger all;
  delete from app.design_versions where design in (select id from app.designs where kind = 'page'); delete from app.designs where kind = 'page'`);

onBoth("after an update all three result screens are there, also when a form has the short name of one of them", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin();
  await withoutScreens(db);
  const doc: FormDoc = { kind: "form", title: "Team interview", about: "team", pages: [{ id: "p_talk", title: "Talk", items: [counter("q_talk1", "Questions")] }] };
  assert.equal((await publish(boss, "team", { doc, base: null, same: [], note: "" })).status, 200);
  await firstStart(db);
  await publish(boss, "team_2", await wish(boss, "team_2", page => { page.title = "One robot"; }));
  await firstStart(db); // it stays with these three, whatever they are called by then
  const { designs } = (await (await phone()).call<Bundle>("GET", "/api/bundle")).body;
  assert.deepEqual(designs.filter(({ kind }) => kind === "page").map(({ slug, live }) => [slug, (live.doc as PageDoc).about]), [["teams", "event"], ["board", "event"], ["picklist", "event"], ["planner", "event"], ["team_2", "team"]]);
});

onBoth("after an update a table sorts the options as the form offers them now, before anybody publishes again", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), option = (id: string, label: string) => ({ id, label });
  const climb: Item = { id: "q_climb1", type: "choice", label: "Climb", width: "full", set: {}, options: [option("o_none", "None"), option("o_low", "Low"), option("o_high", "High")] };
  await change(boss, "match", doc => doc.pages[1].items.push(climb));
  await change(boss, "match", doc => itemByColumn(doc, "climb").options!.splice(2, 0, option("o_mid", "Middle")));
  const asked = async () => (await design("match")).asked, right = await asked(), old = structuredClone(right), stored = old.find(({ id }) => id === climb.id)!;
  stored.options = [...stored.options.filter(({ id }) => id !== "o_mid"), option("o_mid", "Middle")]; // so the release before has kept them
  await db.query("update app.designs set asked = $1 where slug = 'match'", [JSON.stringify(old)]);
  await firstStart(db);
  assert.deepEqual((await asked()).find(({ id }) => id === climb.id)!.options.map(({ label }) => label), ["None", "Low", "Middle", "High"]);
  assert.deepEqual(await asked(), right, "and nothing else has changed");
});

onBoth("the bundle has a tag that changes with its content and spares a phone the download", async db => {
  const { phone, admin } = await makeApp(db);
  const scout = await phone();
  const first = await scout.call<Bundle>("GET", "/api/bundle");
  const etag = first.headers.get("etag")!;
  assert.equal(etag, '"' + first.body.tag + '"');
  for (const known of [etag, "W/" + etag]) assert.equal(
    (await scout.raw("GET", "/api/bundle", undefined, { "if-none-match": known })).status, 304,
  );
  assert.equal((await scout.call("POST", "/api/hello", {})).body.tag, first.body.tag);
  await (await admin()).call("PUT", "/api/admin/settings", { seats: { red1: "Avery", red9: "Nobody" } });
  const second = await scout.call<Bundle>("GET", "/api/bundle", undefined, { "if-none-match": etag });
  assert.deepEqual([second.status, second.body.seats], [200, { red1: "Avery" }]);
  assert.notEqual(second.body.tag, first.body.tag);
});

onBoth("only admins hear who has changed a screen and why, and the phone of a scout can still bring such a version back", async db => {
  const { admin, phone, design } = await makeApp(db), boss = await admin("Samantha"), scout = await phone();
  await publish(boss, "team", await wish(boss, "team", doc => { doc.items.pop(); }, { note: "Because of the trouble with Jonah" }));
  await publish(boss, "board", await wish(boss, "board", doc => { doc.items.pop(); }, { note: "Too long" }));
  await publish(boss, "match", await wish(boss, "match", doc => { doc.pages[0].items.push(counter("q_fouls1", "Fouls")); }, { note: "Fouls are new" }));
  await boss.call("PUT", "/api/admin/designs/board", { isAway: true });
  const versions = async (who: Phone) => {
    const { designs, away } = (await who.call<Bundle>("GET", "/api/bundle")).body;
    return Object.fromEntries([...designs, ...away].map(({ slug, live }) => [slug, live]));
  };
  const seen = await versions(scout), all = await versions(boss), words = ({ by, note }: Version) => [by, note];
  assert.deepEqual([words(seen.team!), words(seen.board!), words(seen.match!)], [["", ""], ["", ""], ["Samantha", "Fouls are new"]]);
  assert.deepEqual([words(all.team!), words(all.board!)], [["Samantha", "Because of the trouble with Jonah"], ["Samantha", "Too long"]]);

  const { id } = await design("team");
  await db.query("alter table app.design_versions disable trigger all; delete from app.design_versions where id = '" + seen.team!.id + "'; update app.designs set live = null where slug = 'team'");
  assert.deepEqual((await scout.call("PUT", "/api/versions/" + seen.team!.id, { version: seen.team })).body, { id: seen.team!.id, hash: seen.team!.hash });
  assert.equal((await db.query("select by from app.design_versions where design = $1 and number = 2", [id]))[0]!.by, "Unknown");
});

onBoth("trying changes nothing and says what a publish would do", async db => {
  const { admin, design, phone, report } = await makeApp(db), boss = await admin(), scout = await phone(), before = await design("match");
  await scout.send(await report({ driver_rank: 4 }));
  const next = await wish(boss, "match", doc => {
    itemByColumn(doc, "driver_rank").label = "Driver skill";
    doc.pages[0].items.push(counter("q_fouls1", "Fouls"));
  });
  const body = await attempt(boss, "match", next);
  assert.deepEqual(body.stops, []);
  assert.deepEqual(body.asks, [{
    key: itemByColumn(before.live.doc as FormDoc, "driver_rank").id, was: "Driver rank", now: "Driver skill", option: false, answers: 1,
  }]);
  assert.deepEqual(body.changes.map(c => [c.what, c.about]), [["Added", "Fouls"], ["Renamed", "Driver rank is now Driver skill"]]);
  assert.equal(body.number, 2);
  assert.deepEqual(await design("match"), before);
});

onBoth("new words need a person who has seen exactly these words", async db => {
  const { admin, design } = await makeApp(db);
  const boss = await admin();
  const old = await design("match");
  const key = itemByColumn(old.live.doc as FormDoc, "driver_rank").id;
  const next = await wish(boss, "match", doc => { itemByColumn(doc, "driver_rank").label = "Driver skill"; });
  const refused = await publish(boss, "match", next);
  assert.equal(refused.status, 409);
  assert.match(refused.body.error!, /still means the same: Driver rank is now Driver skill/);
  assert.equal((await publish(boss, "match", { ...next, same: [{ key, now: "Driver talent" }] })).status, 409, "confirmed for other words");
  const done = await publish(boss, "match", { ...next, same: [{ key, now: "Driver skill" }], note: "Clearer" });
  assert.deepEqual([done.status, done.body.number, done.body.note, done.body.by], [200, 2, "Clearer", "Sam"]);
  assert.equal((await design("match")).live.id, done.body.id);
  assert.equal((await design("match")).asked.find(q => q.id === key)!.column, "driver_rank");
});

onBoth("an option counts its own answers when it gets a new name", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone();
  const options = itemByColumn((await boss.call<DesignFile>("GET", "/api/admin/designs/pit")).body.doc as FormDoc, "prog_lang").options!;
  for (const [n, column] of [0, 0, 1].entries()) await scout.send(await report(
    { prog_lang: options[column]!.id }, { team: "99" + n, match: null, seat: null }, "pit",
  ));
  const next = await wish(boss, "pit", doc => { itemByColumn(doc, "prog_lang").options![0]!.label = "Java or Kotlin"; });
  assert.deepEqual(
    (await attempt(boss, "pit", next)).asks.map(a => [a.was, a.now, a.option, a.answers]), [["Java", "Java or Kotlin", true, 2]],
  );
});

onBoth("a publish from an old state is refused, and pressing twice publishes once", async db => {
  const app = await makeApp(db), { admin } = app, sam = await admin("Sam"), priya = await admin("Priya");
  const hers = await wish(priya, "match", doc => doc.pages[0].items.push(counter("q_fouls1", "Fouls")));
  const his = await wish(sam, "match", doc => doc.pages[0].items.push(counter("q_drops1", "Drops")));
  const first = await publish(priya, "match", hers), again = await publish(priya, "match", hers);
  assert.deepEqual([again.status, again.body.id], [200, first.body.id]);
  const late = await publish(sam, "match", his);
  assert.equal(late.status, 409);
  assert.match(late.body.error!, /Version 2 was published in between, by Priya\. Look at it first\./);
  assert.equal((await versions(app, "match")).length, 2);
});

onBoth("an older version is never called newer, also when the clock of the server was ahead on the day it was published", async db => {
  const { admin } = await makeApp(db), boss = await admin(), isNewer = async () => (await boss.call<Status>("GET", "/api/admin/status")).body.designs[0]!.hasNewer;
  const add = async (id: string) => change(boss, "match", doc => doc.pages[0].items.push(counter(id, id)));
  await add("q_fouls1");
  await db.query("alter table app.design_versions disable trigger all; update app.design_versions set at = now() + interval '5 hours' where number = 2");
  await add("q_drops1");
  assert.equal(await isNewer(), false);
  await db.query("update app.designs set live = (select id from app.design_versions where number = 2) where slug = 'match'");
  await db.query("update app.design_versions set at = now() + interval '6 hours' where number = 3");
  assert.equal(await isNewer(), true);
});

onBoth("every version can be had again, and an earlier one that is published takes the place of the live one", async db => {
  const app = await makeApp(db), boss = await app.admin(), file = (query = "") => boss.call<DesignFile>("GET", "/api/admin/designs/match" + query);
  const first = (await file()).body;
  await publish(boss, "match", await wish(boss, "match", doc => { doc.title = "Matches"; }));
  const again = (await file("?version=" + first.base)).body, live = (await app.design("match")).live;
  assert.deepEqual([again.doc, again.base, again.versions.length], [first.doc, live.id, 2]);
  const back = { doc: again.doc, base: again.base, same: [], note: "" };
  assert.deepEqual((await attempt(boss, "match", back)).changes.map(c => c.about), ["Matches is now Match"]);
  const { body } = await publish(boss, "match", back);
  assert.deepEqual([body.number, body.hash], [3, (await versions(app, "match"))[0]!.hash]);
  const other = (await app.design("pit")).live.id;
  for (const nothing of ["v_nothing", other]) assert.equal((await file("?version=" + nothing)).status, 404, nothing);
});

onBoth("a form can be taken off the phones and put back, and its reports are taken all the time", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone(), sent = await report({}, {}, "pit");
  const slugs = async () => (await scout.call<Bundle>("GET", "/api/bundle")).body.designs.filter(d => d.kind !== "page").map(d => d.slug);
  const take = async (slug: string, isAway: unknown) => boss.call<Status>("PUT", "/api/admin/designs/" + slug, { isAway });
  const listed = (status: Status) => status.designs.slice(0, 4).map(d => [d.slug, d.title, d.isAway]);
  const { body } = await take("pit", true);
  assert.deepEqual(listed(body), [["match", "Match", false], ["pit", "Pit", true], ["ranking", "Ranking", false], ["look", "Look", false]]);
  assert.deepEqual(await slugs(), ["match", "ranking", "look"]);
  assert.deepEqual((await scout.send(sent)).body.id, sent.id);
  assert.match(await (await boss.raw("GET", "/export/pit.csv")).text(), /practice/, "and they can be had as a file");
  await take("pit", false);
  assert.deepEqual(await slugs(), ["match", "pit", "ranking", "look"]);
  for (const [slug, isAway, status] of [["look", true, 404], ["nothing", true, 404], ["pit", "yes", 400]] as const)
    assert.equal((await take(slug, isAway)).status, status, slug);
});

onServer("two admins who publish at the same moment cannot overwrite each other", async db => {
  const app = await makeApp(db), sam = await app.admin("Sam"), priya = await app.admin("Priya");
  const wishes = await Promise.all([sam, priya].map((boss, n) => wish(
    boss, "match", doc => doc.pages[0].items.push(counter("q_extra" + n, "Extra " + n)),
  )));
  const answers = await Promise.all([publish(sam, "match", wishes[0]), publish(priya, "match", wishes[1])]);
  assert.deepEqual(answers.map(a => a.status).sort(), [200, 409]);
  const fresh = {
    doc: { kind: "form", title: "Cage", about: "robot", pages: [{ id: "p_cage", title: "Cage", items: [counter("q_cage1", "Cage")] }] },
    base: null, same: [], note: "",
  };
  const other = structuredClone(fresh);
  other.doc.title = "Cages";
  const both = await Promise.all([publish(sam, "cage", fresh), publish(priya, "cage", other)]);
  assert.deepEqual(both.map(a => a.status).sort(), [200, 409], "also when the form is new");
});

onBoth("a publish that cannot be finished leaves no trace", async db => {
  const app = await makeApp(db), boss = await app.admin(), before = await app.design("match");
  await db.query(`create function app.fail() returns trigger language plpgsql as 'begin raise exception ''disk full''; end';
    create trigger fail before insert on app.columns for each statement execute function app.fail()`); // the last thing a publish does
  const answer = await publish(boss, "match", await wish(boss, "match", doc => doc.pages[0].items.push(counter("q_fouls1", "Fouls"))));
  assert.equal(answer.status, 500);
  assert.deepEqual(await app.design("match"), before);
  assert.equal((await versions(app, "match")).length, 1);
});

onBoth("everything that is wrong with a form is said in sentences, whatever the file contains", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), before = await design("match");
  const cases: [string, (doc: any) => void, RegExp][] = [
    ["a type that changed", doc => {
      itemByColumn(doc, "driver_rank").type = "counter";
      itemByColumn(doc, "driver_rank").set = {};
    }, /cannot turn from rating into counter/],
    ["another subject", doc => { doc.about = "team"; }, /cannot change after the first publish/],
    ["a widget nobody knows", doc => {
      doc.pages[1].items.push(counter("q_new1", "Field", { type: "fieldmap" }));
    }, /uses the widget fieldmap, which this app does not know/],
    ["nine big buttons", doc => {
      for (let n = 0; n < 6; n++) doc.pages[0].items.push(counter("q_big" + n, "Big " + n));
    }, /Only 8 fit on a phone/],
    ["the same id twice", doc => { doc.pages[1].items.push(structuredClone(doc.pages[0].items[0])); }, /uses the same id/],
    ["an id every object has", doc => { doc.pages[1].items.push(counter("constructor", "Drops")); }, /has no proper id/],
    ["a misspelled part", doc => { doc.pages[0].items[0].requried = true; }, /missing, wrong or unknown: pages 1, items 1, requried\./],
    ["a label that is a number", doc => { doc.pages[0].items[1].label = 5; }, /pages 1, items 2, label/],
    ["pages that are no list", doc => { doc.pages = {}; }, /unknown: pages/],
    ["a page that is null", doc => { doc.pages = [null]; }, /unknown: pages 1\./],
    ["another kind", doc => { doc.kind = "look"; }, /missing, wrong or unknown/],
  ];
  for (const [what, change, sentence] of cases) {
    const next = await wish(boss, "match", change);
    const preview = await attempt(boss, "match", next);
    const refused = await publish(boss, "match", next);
    assert.ok(preview.stops.length, what);
    assert.equal(refused.status, 409, what);
    assert.match(refused.body.error!, sentence, what);
  }
  for (const doc of [null, 5, "form", [], {}, { kind: "poster" }]) assert.match(
    (await publish(boss, "match", { doc, base: before.live.id })).body.error!, /not a form, a result screen or a look/,
  );
  assert.match(
    (await publish(boss, "My form", await wish(boss, "match", () => {}, { base: null }))).body.error!,
    /short name may only have small letters/,
  );
  assert.deepEqual(await design("match"), before);
});

onBoth("two forms that share their questions since an older release can both still be published, but neither takes new ones from the other", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { live, asked } = await design("match");
  // The older release let somebody begin a second form with the file of the first one.
  await db.query("insert into app.designs (id, slug, kind, position, live, asked) values ('d_begin', 'beginners', 'form', 9, 'v_begin', $1)", [JSON.stringify(asked)]);
  await db.query("insert into app.design_versions (id, design, number, doc, hash, needs, note, by) values ('v_begin', 'd_begin', 1, $1, $2, '[]', '', '')", [JSON.stringify(live.doc), live.hash]);
  const fouls = counter("q_fouls1", "Fouls"), help = (doc: any) => { doc.pages[0].items[0].help = "Count every one"; };
  for (const [slug, work] of [["match", help], ["beginners", (doc: any) => { help(doc); doc.pages[0].items.push(fouls); }]] as const)
    assert.equal((await publish(boss, slug, await wish(boss, slug, work))).body.number, 2, slug);
  const { status, body } = await publish(boss, "match", await wish(boss, "match", doc => { doc.pages[0].items.push(fouls); }));
  assert.deepEqual([status, body.error], [409, "Fouls belongs to the form Match. Open Match in the editor, then History and Open a file, and publish it there. "
    + "A second form like it begins as a copy, in Setup."]);
});

onBoth("nobody can publish so many versions in a day that the server could not read them any more when it starts", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { live } = await design("match"), next = (title: string) => wish(boss, "match", doc => { doc.title = title; });
  const fill = (hours: number) => db.query(`insert into app.design_versions (id, design, number, doc, hash, needs, note, by, at)
    select 'v_' || $2 || '_' || n, design, number, doc, md5($2 || n), needs, note, by, now() - make_interval(hours => $2::int) from app.design_versions, generate_series(1, 199) n where id = $1`, [live.id, String(hours)]);
  await fill(25);
  assert.equal((await publish(boss, "match", await next("Matches"))).status, 200, "all of these are older than a day");
  await fill(23);
  const { status, body } = await publish(boss, "match", await next("Match reports"));
  assert.deepEqual([status, body.error], [409, "This was published 200 times since yesterday, and more do not work. Go on tomorrow."]);
  assert.equal((await publish(boss, "pit", await wish(boss, "pit", doc => { doc.title = "Pits"; }))).status, 200, "every other form can go on");
});

onBoth("no two forms and no two result screens on the phones get the same title, and one that has it since an older release can go on", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), base = null;
  const form = (title: string): FormDoc => ({ kind: "form", title, about: "team", pages: [{ id: "p_new", title: "New", items: [counter("q_new1", "Wheels")] }] });
  const stops = async (slug: string, doc: unknown, base: string | null = null) => (await attempt(boss, slug, { doc, base })).stops;
  assert.deepEqual(await stops("pit_2", form(" pit")), ["There is a form called pit already. Give this one another title"]);
  assert.deepEqual(await stops("pit_2", form("Teams")), [], "a form and a screen are two things");
  const { live } = await design("board");
  assert.deepEqual(await stops("board", { ...live.doc, title: "Teams" }, live.id), ["There is a result screen called Teams already. Give this one another title"]);
  await boss.call("PUT", "/api/admin/designs/pit", { isAway: true });
  assert.equal((await publish(boss, "pit_2", { doc: form("Pit"), base, same: [], note: "" })).status, 200, "the other one is off the phones");
  await boss.call("PUT", "/api/admin/designs/pit", { isAway: false });
  assert.equal((await publish(boss, "pit", await wish(boss, "pit", doc => { doc.pages[0].title = "Drive train"; }))).status, 200, "during an event nobody has to look for a new title first");
});

onBoth("result screens and looks pass through the same publish, storage and bundle as forms", async db => {
  const { admin, phone, design } = await makeApp(db), boss = await admin(), form = (await design("match")).live.doc as FormDoc;
  const cycles = itemByColumn(form, "teleop_cycles"), words = itemByColumn(form, "comments");
  const tile = (more: Partial<Item>): Item => ({ id: "t_cycles", type: "stat", label: "", width: "half", set: { question: cycles.id }, ...more });
  const page: PageDoc = { kind: "page", title: "Drivers", about: "team", items: [tile({})] };
  const made = await publish(boss, "drivers", { doc: page, base: null, same: [], note: "" });
  assert.deepEqual([made.status, made.body.number, made.body.needs], [200, 1, ["stat"]]);
  const stops = async (doc: PageDoc) => (await attempt(boss, "drivers", { doc, base: made.body.id })).stops;
  assert.deepEqual(await stops({ ...page, items: [tile({}), tile({})] }), [
    "Teleop cycles uses the same id as something else on this screen. What is copied needs an id of its own, for example t_teleop_cycles",
  ]);
  assert.deepEqual(await stops({ ...page, title: " ", about: "event", items: [
    tile({ id: "t_one" }), tile({ id: "t_two", type: "counter", label: "Tap" }), tile({ id: "t_three", type: "trend", label: "By match", set: {} }),
  ] }), [
    "The screen has no title", "What a screen is about cannot change after the first publish. Make a new one instead.",
    "Teleop cycles cannot stand on this screen", "Tap cannot stand on this screen", "Tap has a setting nobody knows: question",
    "By match cannot stand on this screen", "By match: Question is not picked yet",
  ]);
  assert.deepEqual(await stops({ ...page, items: [
    tile({ id: "t_one", set: { question: words.id } }), tile({ id: "t_two", set: { question: "q_nowhere" } }), tile({ id: "t_three", set: { question: cycles.id, how: "Best" } }),
  ] }), [
    "Comments: Question cannot show Comments", "Big number: Question names a question that no form has",
    "Teleop cycles: Show must be Average or Median or Last 3 or Highest or Lowest",
  ]);
  const { changes } = await attempt(boss, "drivers", { base: made.body.id, doc: { ...page, title: "Driving", items: [
    tile({ id: "t_new", type: "rest", label: "Everything else", set: {} }), tile({ width: "full", set: { question: cycles.id, how: "Highest" } }),
  ] } });
  assert.deepEqual(changes.map(({ what, about, data }) => [what, about, data].join(" | ")), [
    "Renamed the screen | Drivers is now Driving | Saved answers stay as they are.", "Added | Everything else | Saved answers stay as they are.",
    "Resized | Teleop cycles | Saved answers stay as they are.", "Changed settings | Teleop cycles | Saved answers stay as they are.",
  ]);
  const look = (await design("look")).live.doc as LookDoc;
  const next = { doc: { ...look, accent: "#336699" }, base: (await design("look")).live.id, same: [], note: "" };
  assert.deepEqual((await attempt(boss, "look", next)).changes, [{ what: "Changed", about: "the button color", data: "Saved answers stay as they are." }]);
  assert.equal((await publish(boss, "look", next)).body.number, 2);
  assert.match(
    (await publish(boss, "look", { ...next, doc: { ...look, accent: "red", logo: "https://example.org/x.png" } })).body.error!,
    /published in between.*accent must look like #f2b45f\. The logo must be/,
  );
  assert.match(
    (await publish(boss, "look", { doc: page, base: (await design("look")).live.id })).body.error!, /A look cannot turn into a result screen/,
  );
  const bundle = (await (await phone()).call<Bundle>("GET", "/api/bundle")).body;
  assert.deepEqual(bundle.designs.map(d => d.slug), ["match", "pit", "ranking", "look", "teams", "board", "picklist", "planner", "team", "drivers"]);
  assert.deepEqual(bundle.designs.at(-1)!.live.doc, page);
  assert.deepEqual(bundle.designs.at(-1)!.asked, []);
});

onBoth("columns keep their names and their order for ever, and new ones stand at the end", async db => {
  const { admin, design } = await makeApp(db);
  const boss = await admin();
  const columns = async () => (await db.query(
    "select name from app.columns where design = $1 order by place", [(await design("match")).id],
  )).map(c => c.name);
  const start = [
    "auto_cycles", "teleop_cycles", "breakdown", "driver_rank", "driver_rank_extra", "defense_rank", "defense_rank_extra", "comments",
  ];
  assert.deepEqual(await columns(), start);
  // Retire one, put the rest in another order, add two with the same name, and one rating without the extra button.
  await publish(boss, "match", await wish(boss, "match", doc => {
    doc.pages[1].items = doc.pages[1].items.filter((i: Item) => i.column !== "defense_rank").reverse();
    doc.pages[1].items.unshift(counter("q_clim1", "Climb"), counter("q_clim2", "Climb"), counter("q_intake", "Intake", { type: "rating" }));
  }));
  assert.deepEqual(await columns(), [...start, "climb", "climb_2", "intake"]);
  assert.deepEqual((await design("match")).asked.map(q => q.column), [
    "auto_cycles", "teleop_cycles", "breakdown", "driver_rank", "defense_rank", "comments", "climb", "climb_2", "intake",
  ]);
  assert.equal((await design("match")).asked.find(q => q.column === "defense_rank")!.until, 1);
  // The rating gets its extra button later: the new column stands at the end, not beside the old one.
  await change(boss, "match", doc => { itemByColumn(doc, "intake").set.extra = "Can’t tell"; });
  assert.deepEqual(await columns(), [...start, "climb", "climb_2", "intake", "intake_extra"]);
});

onBoth("the release before keeps the questions it does not know when it publishes on a newer database", async db => {
  const app = await makeApp(db), boss = await app.admin(), { id, live, asked } = await app.design("match");
  // The newer release had a widget "fieldmap", and a form with it went live. Then somebody went back to this release.
  const doc = structuredClone(live.doc) as FormDoc;
  const map = { id: "q_field01", type: "fieldmap", label: "Start place", column: "start_place" };
  const known = { ...map, kind: "text", extra: "", words: {}, options: [], fixed: {}, since: 2, until: null };
  doc.pages[1]!.items.push({ ...map, width: "full", set: {} });
  await db.query(`insert into app.design_versions (id, design, number, doc, hash, needs, note, by)
    values ('v_newer', $1, 2, $2, '', '[]', '', '')`, [id, JSON.stringify(doc)]);
  await db.query("update app.designs set live = 'v_newer', asked = $2 where id = $1", [id, JSON.stringify([...asked, known])]);
  await db.query(`insert into app.columns (design, place, question, part, name, type)
    select $1, count(*) + 1, 'q_field01', 'value', 'start_place', 'text' from app.columns where design = $1`, [id]);

  assert.equal((await publish(boss, "match", await wish(boss, "match", doc => doc.pages[1].items.pop()))).status, 200);
  assert.deepEqual((await app.design("match")).asked.at(-1), known);
  await updateViews(db);
  assert.equal(await viewProblem(db), null);
  assert.equal((await boss.raw("GET", "/export/match.csv")).status, 200);
});
