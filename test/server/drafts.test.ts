// Drafts: every change is a row of its own, so two admins can work on one form, and a lost answer or a repeat does no harm.
import assert from "node:assert/strict";
import type { Bundle, DesignFile, Draft, Named, Status } from "../../src/shared/api.ts";
import { anewDoc, editsTo, replay, type Edit, type Sent } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { newId } from "../../src/shared/text.ts";
import type { Doc, FormDoc, Item } from "../../src/shared/types.ts";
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
  assert.deepEqual(body.edits!.map(({ edit, by }) => [edit.id, by]), [[rename.id, "Sam"], [fouls.id, "Priya"]]);
  assert.deepEqual((await send(sam, "match", fouls, rename)).body.edits!.length, 2, "whatever comes again changes nothing");
  const climbs = add("Climbs");
  assert.equal((await send(sam, "pit", { ...climbs, home: "p_unknown" } as Sent, climbs)).body.edits!.length, 1, "also twice in one go");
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

onBoth("a value that no setting can hold is refused, and one that lies in a draft already locks nobody out of Setup or the editor", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id, live } = await design("match");
  const driver = itemByColumn(live.doc as FormDoc, "driver_rank"), change = (to: unknown) => sent({ do: "set", part: driver.id, key: "set.high", to });
  const wrong = [change({ toString: null }), change([1]), change([["Best"]]), change([null]), { ...add("Fouls"), value: counter("q_fouls1", "Fouls", { set: { max: {} } }) } as Sent];
  for (const edit of wrong) assert.equal((await send(boss, "match", edit)).status, 400, JSON.stringify(edit));
  for (const edit of wrong) await db.query("insert into app.draft_edits (design, edit, by) values ($1, $2, 'Zelda')", [id, JSON.stringify(edit)]);
  assert.deepEqual([(await statusOf(boss, "match"))!.changes, (await statusOf(boss, "match"))!.draft], [0, null]);
  const file = await open(boss, "match");
  assert.deepEqual([file.edits, shown(file)], [[], live.doc]);
  assert.equal((await send(boss, "match", change({ toString: null }))).status, 400, "nor do they open the door for others");
  const words = change("Great");
  assert.deepEqual((await send(boss, "match", words, change(null))).body.edits!.map(({ edit }) => edit.id)[0], words.id);
});

onBoth("no setting is called like something that every object has, because nobody could throw that change away again", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id, live } = await design("match"), { id: part } = itemByColumn(live.doc as FormDoc, "auto_cycles");
  const wrong = ["constructor", "toString", "__proto__"].map(name => sent({ do: "set", part, key: "set." + name, to: 5 }));
  for (const edit of wrong) await send(boss, "match", edit);
  assert.deepEqual((await open(boss, "match")).edits, []);
  for (const edit of wrong) await db.query("insert into app.draft_edits (design, edit, by) values ($1, $2, 'Zelda')", [id, JSON.stringify(edit)]);
  const file = await open(boss, "match");
  assert.deepEqual([file.edits, editsTo(shown(file), live.doc)], [[], []], "nor does one count that lies in a draft from before");
});

onBoth("the server takes no change that no person can have made", async db => {
  const { admin } = await makeApp(db), boss = await admin(), many = (n: number) => Array.from({ length: n }, (_, k) => add("Question " + k)), note = "x".repeat(1_900_000);
  for (const edits of [many(501), [{ ...add("Fouls"), note }], [{ ...add("Fouls"), do: "constructor" }], [sent({ do: "set", part: "", key: "title", to: note })]])
    assert.equal((await send(boss, "match", ...(edits as Sent[]))).status, 400);
  assert.equal((await send(boss, "match", ...many(500))).status, 200);
  assert.equal((await send(boss, "match", ...many(100))).status, 400, "with the options of its questions the form would have more than 600 parts");
  const doc = { kind: "form", title: "Long", about: "robot", pages: [{ id: "p_long", title: "Long", items: Array.from({ length: 600 }, (_, k) => counter("q_long" + k, "Question " + k)) }] };
  const { status, body } = await boss.call("POST", "/api/admin/designs", { doc });
  assert.deepEqual([status, body.error], [400, "This has 601 pages, questions and options, and more than 600 do not work."]);
});

onBoth("a draft with too many changes says so, and can still be thrown away or published", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id, live } = await design("match"), rename = (to: string) => sent({ do: "set", part: "", key: "title", to });
  const fill = () => db.query(`insert into app.draft_edits (design, edit, by) select $1, jsonb_build_object('id', 'e_' || md5(n || random()::text), 'do', 'set', 'part', '', 'key', 'title', 'to', 'Title ' || n), 'Sam'
    from generate_series(1, 4999) n`, [id]);
  await fill();
  assert.equal((await send(boss, "match", rename("The last one"))).body.edits!.length, 5000);
  const { status, body } = await send(boss, "match", rename("One too many"));
  assert.deepEqual([status, (body as unknown as { error: string }).error], [400, "There are too many changes in this draft. Publish them, or throw all of them away under History."]);
  assert.deepEqual((await send(boss, "match", rename("Match"))).body.edits, [], "that leads back to the live version, so nothing of it is needed any more");
  assert.equal((await send(boss, "match", rename("Matches"))).body.edits!.length, 1);

  const long = Array.from({ length: 450 }, () => sent({ do: "set", part: "", key: "title", to: "x".repeat(1900) })), statuses: number[] = [];
  for (let n = 0; n < 3; n++) statuses.push((await send(boss, "match", ...long.map(edit => ({ ...edit, id: newId("e") })))).status);
  assert.deepEqual(statuses, [200, 200, 400], "two million letters are too much as well");
  assert.deepEqual((await send(boss, "match", rename("Match"))).body.edits!.length, 902, "as long as there is room, going back is a change like all others");
  await db.query("delete from app.draft_edits");

  await fill();
  const file = await open(boss, "match");
  const done = await publish(boss, "match", { doc: shown(file), base: live.id, same: [], note: "", edits: file.edits.map(({ edit }) => edit.id) });
  assert.deepEqual([done.status, (await open(boss, "match")).edits], [200, []]);
});

onBoth("many drafts together have a limit too, or a few minutes with a lent tablet would keep the server busy at every look at Setup", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id, live } = await design("pit"), climb = { kind: "form", title: "Climb", about: "robot", pages: [] };
  await db.query(`insert into app.draft_edits (design, edit, by) select $1, jsonb_build_object('id', 'e_' || md5(n::text), 'do', 'set', 'part', '', 'key', 'title', 'to', 'Pit'), 'Sam' from generate_series(1, 19999) n`, [id]);
  const fouls = add("Fouls"), part = (fouls as { value: Item }).value.id;
  assert.equal((await send(boss, "match", fouls)).status, 200);
  const { status, body } = await send(boss, "match", add("Penalties")), more = await boss.call("POST", "/api/admin/designs", { doc: climb });
  assert.deepEqual([status, body, more.status], [400, { error: "There are too many changes that nobody has published. Publish some of them, or throw them away under History." }, 409]);
  assert.deepEqual((await send(boss, "match", sent({ do: "remove", part }))).body.edits, [], "to throw one away always works");
  await publish(boss, "pit", { doc: live.doc, base: live.id, same: [], note: "", edits: (await open(boss, "pit")).edits.map(({ edit }) => edit.id) });
  assert.deepEqual([(await send(boss, "match", add("Penalties"))).status, (await boss.call("POST", "/api/admin/designs", { doc: climb })).status], [200, 200]);
});

onBoth("nobody can begin so many forms that Setup would take minutes to open", async db => {
  const { admin } = await makeApp(db), boss = await admin(), doc = { kind: "form", title: "Climb", about: "robot", pages: [] };
  await db.query("insert into app.designs (id, slug, kind, position) select 'd_' || n, 'extra_' || n, 'form', 10 + n from generate_series(1, 92) n");
  assert.deepEqual([(await boss.call("POST", "/api/admin/designs", { doc })).status, (await boss.call("POST", "/api/admin/designs", { doc })).status], [200, 409]);
  const own: FormDoc = { kind: "form", title: "Hang", about: "robot", pages: [{ id: "p_hang", title: "Hang", items: [counter("q_hang1", "Hangs")] }] };
  assert.equal((await publish(boss, "hang", { doc: own, base: null, same: [], note: "" })).body.error, "There are 100 forms and screens already, and more do not work.");
});

onBoth("what a publish locks stays as it went live, whether a change to it came right before that publish or hours after it", async db => {
  const { admin, design } = await makeApp(db), sam = await admin("Sam"), priya = await admin("Priya");
  const where: Item = { id: "q_where1", type: "choice", label: "Where", width: "full", set: {}, options: [{ id: "o_left", label: "Left" }, { id: "o_right", label: "Right" }] };
  const doc: FormDoc = { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb", title: "Climb", items: [where] }] };
  await sam.call("POST", "/api/admin/designs", { doc });
  const about = () => sent({ do: "set", part: "", key: "about", to: "team" }), many = () => sent({ do: "set", part: where.id, key: "set.many", to: true });
  const seen = await open(sam, "climb"); // Sam reads what would go live
  assert.equal((await send(priya, "climb", about(), many())).body.edits!.length, seen.edits.length + 2, "before the first publish both can change");
  const go = async (file: DesignFile) => {
    const wish = { doc: shown(file), base: file.base, same: [], note: "", edits: file.edits.map(({ edit }) => edit.id) };
    return publish(sam, "climb", { ...wish, same: (await attempt(sam, "climb", wish)).asks });
  };
  assert.equal((await go(seen)).status, 200);
  assert.deepEqual([(await open(priya, "climb")).edits, (await statusOf(sam, "climb"))!.changes], [[], 0]);

  const words = sent({ do: "set", part: where.id, key: "set.extra", to: "Not sure" }), fresh = sent({ do: "add", value: { ...where, id: "q_where2", options: where.options!.map(o => ({ ...o, id: o.id + "2" })) }, home: "p_climb", after: null });
  const open2 = sent({ do: "set", part: "q_where2", key: "set.many", to: true });
  const stored = async () => (await db.query("select count(*) as n from app.draft_edits where not published"))[0]!.n, before = await stored();
  const late = await send(priya, "climb", about(), many(), words, fresh, open2); // her tablet had no signal until now
  assert.equal(await stored() - before, 3, "what does not count is not kept either, or anybody could fill the disk with it");
  assert.deepEqual([late.status, late.body.edits!.map(({ edit }) => edit.id)], [200, [words.id, fresh.id, open2.id]], "everything else counts, also the same setting of a question that is new");
  assert.equal((await go(await open(sam, "climb"))).body.number, 2, "and the form can be published again");
  const live = (await design("climb")).live.doc as FormDoc;
  assert.deepEqual([live.about, itemsOf(live).map(item => item.set)], ["robot", [{ many: true }, { extra: "Not sure" }]]);
});

onBoth("the editor gets what was asked before, how often it was answered, and every question as it was last, to bring it back", async db => {
  const app = await makeApp(db), boss = await app.admin(), scout = await app.phone();
  await scout.send(await app.report({ driver_rank: 4, comments: "Fast" }));
  const first = await open(boss, "match"), driver = itemByColumn(first.doc as FormDoc, "driver_rank");
  assert.equal(first.saved[driver.id], 1);
  assert.equal(first.saved[itemByColumn(first.doc as FormDoc, "defense_rank").id], undefined, "what was left empty is no answer");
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
  assert.deepEqual(await statusOf(boss, "climb"), { slug: "climb", kind: "form", title: "2027 Climb", live: null, versions: 0, hasNewer: false, isAway: true, changes: 1,
    draft: { by: "Sam", at: (await statusOf(boss, "climb"))!.draft!.at }, about: "robot", gaps: 0 });
  assert.equal(await design("climb"), undefined);
  assert.equal((await make()).body.slug, "climb_2", "a name that is taken gets a number");
  for (const [title, slug] of [["Équipe", "equipe"], ["2027", "form"]]) assert.equal((await make({ ...doc, title })).body.slug, slug);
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

onBoth("a change to a form that was thrown away never lands in another one with the same short name, and neither does a publish", async db => {
  const { admin } = await makeApp(db), boss = await admin(), address = "/api/admin/designs/climb";
  const doc: FormDoc = { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb", title: "Climb", items: [counter("q_climb1", "Climbs")] }] };
  const make = () => boss.call("POST", "/api/admin/designs", { doc });
  await make();
  const { id } = await open(boss, "climb"), rename = sent({ do: "set", part: "", key: "title", to: "Hang" });
  await boss.call("DELETE", address);
  await make();
  assert.equal((await boss.call("POST", address + "/edits", { edits: [rename], design: id })).status, 404);
  assert.equal((shown(await open(boss, "climb")) as FormDoc).title, "Climb");
  const wish = { doc: { ...doc, title: "Hang" }, base: null, same: [], note: "" };
  assert.equal((await publish(boss, "climb", { ...wish, design: id })).status, 404);
  assert.equal((await publish(boss, "climb", { ...wish, design: (await open(boss, "climb")).id })).body.number, 1);
});

onBoth("an editor that knows the last change is not sent the whole draft again", async db => {
  const { admin } = await makeApp(db), boss = await admin(), fouls = add("Fouls"), climbs = add("Climbs");
  const ask = async (known: string | undefined, ...edits: Sent[]) => (await boss.call<Draft>("POST", "/api/admin/designs/match/edits", { edits, known })).body.edits;
  await send(boss, "match", fouls);
  assert.equal(await ask(fouls.id), null);
  assert.equal((await ask(undefined))!.length, 1);
  assert.equal((await ask(fouls.id, climbs))!.length, 2, "with a new one on top all of them come");
});

onBoth("what a newer release has left in a draft does not stop the changes of this one", async db => {
  const { admin, design } = await makeApp(db), boss = await admin(), { id } = await design("match");
  const strange = { id: newId("e"), do: "set", part: "", key: "shiny", to: true };
  await db.query("insert into app.draft_edits (design, edit, by) values ($1, $2, 'Newer')", [id, JSON.stringify(strange)]);
  assert.equal((await send(boss, "match", add("Fouls"))).body.edits!.length, 2);
});

onBoth("a form cannot take the questions of another one, because result screens would lose their numbers", async db => {
  const { admin } = await makeApp(db), boss = await admin(), { doc } = await open(boss, "match");
  const other = { ...doc, title: "Other" } as FormDoc, stopsOf = async (what: FormDoc) => (await attempt(boss, "other", { doc: what, base: null })).stops;
  assert.deepEqual(await stopsOf(other), ["Auto cycles and 5 more questions belong to the form Match. Open Match in the editor, then History and Open a file, "
    + "and publish it there. A second form like it begins as a copy, in Setup"]);
  assert.deepEqual(await stopsOf(anewDoc(other)), []);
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

  const many = () => Array.from({ length: 250 }, (_, n) => add("More " + n)); // each lot fits, but not all of them together
  const answers = await Promise.all(bosses.map(boss => send(boss, "match", ...many())));
  assert.deepEqual(answers.map(({ status }) => status).sort(), [200, 200, 400], "what comes at the same moment is looked at together");
});
