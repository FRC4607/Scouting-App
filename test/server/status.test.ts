// What Setup is told about the event, the devices and the server itself.
import assert from "node:assert/strict";
import type { Status } from "../../src/shared/api.ts";
import type { FormDoc, Match } from "../../src/shared/types.ts";
import { chooseEvent, eventInfo, saveTyped } from "../../src/server/db/events.ts";
import { canStore } from "../../src/server/db/settings.ts";
import { itemByColumn, makeApp, publish, type Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";

const statusOf = async (boss: Phone): Promise<Status> => (await boss.call<Status>("GET", "/api/admin/status")).body;
const designIn = ({ designs }: Status, slug: string) => designs.find(design => design.slug === slug)!;
const today = new Date().toISOString().slice(0, 10);

onBoth("reports that were saved during the event and lie in another one are counted, and those from before are not", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone();
  const practice = (await eventInfo(db, "practice"))!, hour = 60 * 60_000, at = (hours: number) => new Date(Date.now() - hours * hour).toISOString();
  const first: Match = { key: "qm1", time: Math.floor(Date.now() / 1000), red: [], blue: [] };
  await saveTyped(db, { ...practice, key: "2027real", practice: false, starts: at(24).slice(0, 10), matches: [first] });
  await chooseEvent(db, "2027real");
  for (const [match, hours] of [["qm1", 0.1], ["qm2", 1]] as const) await scout.send(await report({}, { event: "practice", match, savedAt: at(hours) }));
  for (const hours of [1, 72]) await scout.send(await report({}, { event: "practice", match: null, seat: null, savedAt: at(hours) }, "pit"));
  assert.deepEqual((await statusOf(boss)).strays, { event: "practice", count: 2 }, "scouts are in the pits from the first day on, but nobody watches a match before the first one");
  await chooseEvent(db, "practice");
  assert.equal((await statusOf(boss)).strays, null, "to practice one can go back at any time");
});

onBoth("before there is a schedule a try in the practice event is no report from the event, and what was seen in the pits still is", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone();
  const practice = (await eventInfo(db, "practice"))!, strays = async () => (await statusOf(boss)).strays;
  const event = { ...practice, key: "2027real", practice: false, starts: today, matches: [] as Match[] }, now = Math.floor(Date.now() / 1000);
  await saveTyped(db, event);
  await chooseEvent(db, "2027real");
  await scout.send(await report({}, { event: "practice" }));
  assert.equal(await strays(), null, "the day before the first match everybody learns the form");
  await scout.send(await report({}, { event: "practice", match: null, seat: null }, "pit"));
  assert.deepEqual(await strays(), { event: "practice", count: 1 });
  await saveTyped(db, { ...event, matches: [{ key: "qm1", time: now + 20 * 60 * 60, red: [], blue: [] }] });
  assert.deepEqual(await strays(), { event: "practice", count: 1 }, "also when the schedule has come since");
  await saveTyped(db, { ...event, matches: [{ key: "qm1", time: now, red: [], blue: [] }] });
  assert.deepEqual(await strays(), { event: "practice", count: 2 });
  await saveTyped(db, event);
  await scout.send(await report({}, { event: "2027real" }));
  assert.deepEqual(await strays(), { event: "practice", count: 2 }, "some events never get a schedule, and there scouts type every match");
});

onBoth("it says when phones got something new for the last time, whoever has changed what", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), was = async () => Date.parse((await statusOf(boss)).changedAt!);
  let before = await was();
  const { live } = await design("match"), event = (await eventInfo(db, "practice"))!;
  const changes = {
    "a publish": () => publish(boss, "match", { doc: { ...live.doc, title: "Matches" } as FormDoc, base: live.id, same: [], note: "" }),
    "another plan": () => boss.call("PUT", "/api/admin/settings", { seats: { red1: "Mia" } }),
    "a form off the phones": () => boss.call("PUT", "/api/admin/designs/pit", { isAway: true }),
    "another order": () => boss.call("PUT", "/api/admin/designs/ranking", { up: true }),
    "a schedule": () => saveTyped(db, { ...event, matches: event.matches.slice(1) }),
    "another event": () => boss.call("PUT", "/api/admin/settings", { event: "practice" }),
  };
  for (const [what, change] of Object.entries(changes)) {
    await new Promise(resolve => setTimeout(resolve, 5));
    await change();
    const now = await was();
    assert.ok(now > before, what);
    before = now;
  }
});

onBoth("a form or a screen moves up in its own list, and the first of a list stays where it is", async db => {
  const { admin } = await makeApp(db), boss = await admin(), order = async () => (await statusOf(boss)).designs.map(({ slug }) => slug);
  assert.deepEqual(await order(), ["match", "pit", "ranking", "look", "teams", "board", "picklist", "planner", "team"]);
  const up = (slug: string) => boss.call("PUT", "/api/admin/designs/" + slug, { up: true });
  for (const slug of ["ranking", "team", "match", "teams"]) assert.equal((await up(slug)).status, 200);
  assert.deepEqual(await order(), ["match", "ranking", "pit", "look", "teams", "board", "picklist", "team", "planner"], "teams is above all other screens already, although the look stands above it");
  assert.equal((await up("nothing")).status, 404);
});

onBoth("a screen says how many of its tiles show what nobody is asked any more", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), gaps = async (slug: string) => designIn(await statusOf(boss), slug).gaps;
  assert.deepEqual([await gaps("team"), await gaps("board"), await gaps("teams")], [0, 0, 0]);
  const { live } = await design("match"), doc = structuredClone(live.doc) as FormDoc, teleop = itemByColumn(doc, "teleop_cycles").id;
  for (const page of doc.pages) page.items = page.items.filter(({ id }) => id !== teleop);
  await publish(boss, "match", { doc, base: live.id, same: [], note: "" });
  assert.equal(await gaps("team"), 2);
  await boss.call("PUT", "/api/admin/designs/match", { isAway: true });
  assert.ok(await gaps("team") > 2, "nor is anybody asked what stands on a form that is off the phones");
});

onBoth("one draft that nobody can read keeps no admin out of Setup", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id } = await design("match");
  const bad = { id: "e_12345678", do: "add", value: null, home: "", after: null };
  await db.query("insert into app.draft_edits (design, edit, by) values ($1, $2, 'Zelda')", [id, JSON.stringify(bad)]);
  const { changes, draft } = designIn(await statusOf(boss), "match");
  assert.deepEqual([changes, draft!.by], [1, "Zelda"]);
});

onBoth("a screen of an admin that stays open is not sent the same thing twice", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone();
  await scout.send(await report());
  for (const path of ["/api/admin/status", "/api/admin/reports?event=practice"]) {
    const ask = async (known: string) => { const answer = await boss.raw("GET", path, undefined, { "if-none-match": known }); return { status: answer.status, etag: answer.headers.get("etag")!, length: (await answer.text()).length }; };
    const first = await ask("");
    assert.ok(first.status === 200 && first.length > 100, path);
    assert.deepEqual(await ask(first.etag), { status: 304, etag: first.etag, length: 0 }, path);
    await scout.send(await report({ auto_cycles: 2.5 }, { match: "qm2" }));
    assert.equal((await ask(first.etag)).status, 200, path);
  }
});

onBoth("it says how much room there is, and that nothing can be stored when the database takes no changes", async db => {
  const { admin } = await makeApp(db), { canStore: can, room } = await statusOf(await admin());
  assert.ok(can && room! > 1e6);
  await db.tx(async tx => {
    await tx.query("set transaction read only");
    assert.equal(await canStore(tx), false);
  }).catch(() => {}); // the transaction ends with the error
});
