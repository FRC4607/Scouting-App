// Drafts: every change is a row of its own, so two admins can work on one form, and a lost answer or a repeat does no harm.
import assert from "node:assert/strict";
import type { Bundle, DesignFile, Draft, Named, Status } from "../../src/shared/api.ts";
import { anewDoc, replay, type Edit, type Sent } from "../../src/shared/draft.ts";
import { newId } from "../../src/shared/text.ts";
import type { Doc, FormDoc } from "../../src/shared/types.ts";
import { attempt, counter, itemByColumn, makeApp, publish, type Phone } from "../help/app.ts";
import { onBoth, onServer } from "../help/db.ts";

const sent = (edit: Edit, id = newId("e")): Sent => ({ ...edit, id });
const send = (boss: Phone, slug: string, ...edits: Sent[]) => boss.call<Draft>("POST", "/api/admin/designs/" + slug + "/edits", { edits });
const open = async (boss: Phone, slug: string) => (await boss.call<DesignFile>("GET", "/api/admin/designs/" + slug)).body;
/** What the editor shows. */
const shown = ({ doc, edits }: DesignFile) => replay(doc, edits.map(({ edit }) => edit));
const add = (label: string): Sent => sent({ do: "add", value: counter(newId("q"), label), home: "p_965c2df93dd6", after: null });
const statusOf = async (boss: Phone, slug: string) => (await boss.call<Status>("GET", "/api/admin/status")).body.designs.find(design => design.slug === slug);

onBoth("changes are kept in the order they came, with who made them, and a repeat counts once", async db => {
  const { admin } = await makeApp(db), sam = await admin("Sam"), priya = await admin("Priya");
  const rename = sent({ do: "set", part: "", key: "title", to: "Matches" }), fouls = add("Fouls");
  await send(sam, "match", rename);
  const { body } = await send(priya, "match", rename, fouls);
  assert.deepEqual(body.edits.map(({ edit, by }) => [edit.id, by]), [[rename.id, "Sam"], [fouls.id, "Priya"]]);
  assert.deepEqual((await send(sam, "match", fouls, rename)).body.edits.length, 2, "whatever comes again changes nothing");
  const climbs = add("Climbs");
  assert.equal((await send(sam, "pit", { ...climbs, home: "p_unknown" } as Sent, climbs)).body.edits.length, 1, "also twice in one go");
  await db.query("delete from app.draft_edits where edit->>'id' = $1", [climbs.id]);
  assert.deepEqual((await send(sam, "match")).body, body, "an empty list only asks");
  const file = await open(sam, "match");
  assert.deepEqual([file.edits, file.base], [body.edits, body.base]);
  assert.deepEqual([(shown(file) as FormDoc).title, (shown(file) as FormDoc).pages[0]!.items[0]!.label], ["Matches", "Fouls"]);
  assert.equal((await statusOf(sam, "match"))!.changes, 2);
  assert.equal((await statusOf(sam, "pit"))!.changes, 0);
});

onBoth("a publish takes its own changes out of the draft, and what somebody else did meanwhile stays on top", async db => {
  const { admin, design } = await makeApp(db), sam = await admin("Sam"), priya = await admin("Priya");
  const mine = add("Fouls"), hers = add("Climbs");
  await send(sam, "match", mine);
  const file = await open(sam, "match");
  await send(priya, "match", hers); // Sam does not see it any more before the publish
  const wish = { doc: shown(file), base: file.base, same: [], note: "", edits: [mine.id] };
  assert.equal((await publish(sam, "match", { ...wish, base: "v_other" })).status, 409);
  assert.equal((await open(sam, "match")).edits.length, 2, "a publish that is refused takes nothing out");
  const { status, body } = await publish(sam, "match", wish);
  assert.deepEqual([status, body.number], [200, 2]);
  const labels = (doc: Doc) => (doc as FormDoc).pages[0]!.items.map(item => item.label);
  assert.deepEqual(labels((await design("match")).live.doc), ["Fouls", "Auto cycles", "Teleop cycles", "Broke down?"]);
  const after = await open(priya, "match");
  assert.deepEqual([after.base, after.edits.map(({ edit }) => edit.id)], [body.id, [hers.id]]);
  assert.deepEqual(labels(shown(after)), ["Climbs", "Fouls", "Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.equal((await publish(sam, "match", { ...wish, base: file.base })).body.number, 2, "pressing twice publishes once");
});

onBoth("nobody can store a change that would break the editors of all others", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin();
  const bad: unknown[] = [
    { do: "add", value: null, home: "", after: null }, { do: "add", value: { id: "q_1", type: "counter" }, home: "p_965c2df93dd6", after: null },
    { do: "set", part: "", key: "title", to: 5 }, { do: "set", part: "", key: "title", to: null }, { do: "set", part: "", key: "nonsense", to: "x" },
  ];
  for (const edit of bad) assert.equal((await send(boss, "match", { ...(edit as Edit), id: newId("e") })).status, 400, JSON.stringify(edit));
  assert.equal((await send(boss, "match", { do: "remove", part: "p_1132357aff3e" } as Sent)).status, 400, "nobody could tell a change without an id from its repeat");
  assert.deepEqual((await send(boss, "match")).body.edits, []);
  assert.equal((await send(boss, "nothing", add("Fouls"))).status, 404);
  assert.equal((await send(await phone(), "match", add("Fouls"))).status, 403);
});

onBoth("the editor gets what was asked before, how often it was answered, and every question as it was last, to bring it back", async db => {
  const app = await makeApp(db), boss = await app.admin(), scout = await app.phone();
  await scout.send(await app.report({ driver_rank: 4, comments: "Fast" }));
  const first = await open(boss, "match"), driver = itemByColumn(first.doc as FormDoc, "driver_rank");
  assert.equal(first.saved[driver.id], 1);
  assert.equal(first.known.length, 6);
  const without = replay(first.doc, [{ do: "remove", part: driver.id }]);
  await publish(boss, "match", { doc: without, base: first.base, same: [], note: "" });
  const next = await open(boss, "match");
  assert.deepEqual(next.known.find(item => item.id === driver.id), driver);
  assert.equal(next.asked.find(q => q.id === driver.id)!.until, 1);
  assert.equal((await open(boss, "team")).asked.length, 6 + 34 + 2, "a result screen can show the questions of all forms");
});

onBoth("a new form begins as a draft that no phone sees, gets its short name from the title, and can be thrown away until it is published", async db => {
  const { admin, phone, design } = await makeApp(db), boss = await admin();
  const doc: FormDoc = { kind: "form", title: "2027 Climb", about: "robot", pages: [{ id: "p_climb", title: "Climb", items: [] }] };
  const make = async (what: unknown = doc) => boss.call<Named>("POST", "/api/admin/designs", { doc: what });
  assert.deepEqual((await make()).body, { slug: "climb" });
  assert.deepEqual(await statusOf(boss, "climb"), { slug: "climb", kind: "form", title: "2027 Climb", live: null, versions: 0, hasNewer: false, isAway: true, changes: 1 });
  assert.equal(await design("climb"), undefined);
  assert.equal((await make()).body.slug, "climb_2", "a name that is taken gets a number");
  for (const what of [{ kind: "form" }, null, (await design("look")).live.doc]) assert.equal((await make(what)).status, 400);
  assert.equal((await boss.call("PUT", "/api/admin/designs/climb", { isAway: false })).status, 404, "there is nothing to put on the phones yet");

  await send(boss, "climb", sent({ do: "add", value: counter("q_climb1", "Climbs"), home: "p_climb", after: null }));
  const file = await open(boss, "climb");
  assert.deepEqual([file.base, file.versions, (shown(file) as FormDoc).pages[0]!.items.length], [null, [], 1]);
  const wish = { doc: shown(file), base: null, same: [], note: "", edits: file.edits.map(({ edit }) => edit.id) };
  assert.deepEqual((await attempt(boss, "climb", wish)).stops, []);
  assert.equal((await publish(boss, "climb", wish)).body.number, 1);
  assert.equal((await design("climb")).live.doc.kind, "form");
  assert.equal((await boss.call("DELETE", "/api/admin/designs/climb")).status, 409, "it was published once");
  assert.equal((await boss.call<Status>("DELETE", "/api/admin/designs/climb_2")).body.designs.some(({ slug }) => slug === "climb_2"), false);
  assert.equal((await (await phone()).call("POST", "/api/admin/designs", { doc })).status, 403);
});

onBoth("a change whose answer got lost is not made again after somebody has published it, not even days later", async db => {
  const { admin, design } = await makeApp(db), sam = await admin("Sam"), priya = await admin("Priya");
  const file = await open(sam, "match"), driver = itemByColumn(file.doc as FormDoc, "driver_rank"), away = sent({ do: "remove", part: driver.id });
  await send(sam, "match", away); // the answer never reaches Sam
  const seen = await open(priya, "match");
  await publish(priya, "match", { doc: shown(seen), base: seen.base, same: [], note: "", edits: [away.id] });
  const { live } = await design("match"), back = replay(live.doc, [{ do: "add", value: driver, home: "p_1132357aff3e", after: null }]);
  await publish(priya, "match", { doc: back, base: live.id, same: [], note: "" });
  assert.deepEqual((await send(sam, "match", away)).body.edits, []);
  assert.ok(itemByColumn(shown(await open(sam, "match")) as FormDoc, "driver_rank"));
});

onBoth("what a newer release has left in a draft does not stop the changes of this one", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id } = await design("match");
  const strange = { id: newId("e"), do: "set", part: "", key: "shiny", to: true };
  await db.query("insert into app.draft_edits (design, edit, by) values ($1, $2, 'Newer')", [id, JSON.stringify(strange)]);
  assert.equal((await send(boss, "match", add("Fouls"))).body.edits.length, 2);
});

onBoth("a form cannot take the questions of another one, because result screens would lose their numbers", async db => {
  const { admin } = await makeApp(db), boss = await admin(), { doc } = await open(boss, "match");
  const { stops } = await attempt(boss, "other", { doc, base: null });
  assert.equal(stops[0], "Auto cycles has the id of a question of another form. A copy needs new ids");
  assert.deepEqual((await attempt(boss, "other", { doc: anewDoc(doc), base: null })).stops, []);
});

onBoth("a form that is off the phones stays off them when it is published again, and phones still know what it has asked", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin(), scout = await phone();
  await boss.call("PUT", "/api/admin/designs/pit", { isAway: true });
  await send(boss, "pit", sent({ do: "set", part: "", key: "title", to: "Pits" }));
  const file = await open(boss, "pit");
  await publish(boss, "pit", { doc: shown(file), base: file.base, same: [], note: "", edits: file.edits.map(({ edit }) => edit.id) });
  const { designs, away } = (await scout.call<Bundle>("GET", "/api/bundle")).body;
  assert.equal(designs.some(({ slug }) => slug === "pit"), false);
  assert.deepEqual(away.map(({ slug, asked, live }) => [slug, asked.length, live.number]), [["pit", 34, 2]]);
});

onServer("two admins who change the same form at the same moment both see the same draft", async db => {
  const { admin } = await makeApp(db), bosses = await Promise.all(["Sam", "Priya", "Mia"].map(name => admin(name)));
  await Promise.all(bosses.flatMap(boss => Array.from({ length: 10 }, (_, n) => send(boss, "match", add("Question " + n)))));
  const seen = await Promise.all(bosses.map(boss => open(boss, "match")));
  assert.equal(seen[0]!.edits.length, 30);
  assert.deepEqual(seen[1]!.edits, seen[0]!.edits);
  assert.deepEqual(seen[2]!.edits, seen[0]!.edits);
});
