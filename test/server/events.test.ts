// Events from The Blue Alliance and events typed by hand. The real address is never called: a small server stands in for it.
import assert from "node:assert/strict";
import type { Status, TypeEvent } from "../../src/shared/api.ts";
import type { EventInfo } from "../../src/shared/types.ts";
import { activeEvent, eventInfo, eventList } from "../../src/server/db/events.ts";
import type { Db } from "../../src/server/db/open.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { refreshEvent } from "../../src/server/tba.ts";
import { makeApp, type Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";
import { listen } from "../help/ports.ts";

const side = (numbers: string[], score: unknown = -1) => ({
  score, team_keys: numbers.map(n => "frc" + n), surrogate_team_keys: [], dq_team_keys: [],
});
const match = (key: string, time: number | null, red: string[], blue: string[], more = {}) =>
  ({ key: "2027test_" + key, time, predicted_time: null, alliances: { red: side(red), blue: side(blue) }, ...more });

/** What the stand-in knows. Tests change it as the day goes on. */
function blueAlliance() {
  const today = new Date().toISOString().slice(0, 10);
  const world = {
    asked: [] as string[], full: 0, down: false, same: false,
    event: { key: "2027test", name: "Test Regional", start_date: today, end_date: today } as unknown,
    teams: [["9972", "Iron Moose"], ["9971", "Gear Grinders"], ["9980B", null]].map(([n, nickname]) => ({
      key: "frc" + n, team_number: 1, nickname, name: "Sponsor & School",
    })) as unknown[],
    matches: [
      match("sf1m1", null, ["9971"], ["9972"]), match(
        "qm2", 1200, ["9971", "9972", "9973"], ["9974", "9975", "9976"], { predicted_time: 1300 },
      ),
      match("qm1", 1000, ["9971", "9972", "9973"], ["9974", "9975", "9980B"], { alliances: {
        red: side(["9971", "9972", "9973"], 0), blue: side(["9974", "9975", "9980B"], 55),
      } }),
    ] as unknown[],
  };
  const server = listen((ask, answer) => {
    const parts: Record<string, unknown> = {
      "/event/2027test/simple": world.event, "/event/2027test/teams/simple": world.teams, "/event/2027test/matches/simple": world.matches,
    };
    world.asked.push(ask.url!);
    if (world.down) return void answer.writeHead(200, { "content-type": "text/html" }).end("<h1>Sign in to the Wi-Fi</h1>");
    if (ask.headers["x-tba-auth-key"] !== "good key") return void answer.writeHead(401).end("{}");
    if (!(ask.url! in parts)) return void answer.writeHead(404).end("{}");
    const body = JSON.stringify(parts[ask.url!]), etag = 'W/"' + fingerprint(body) + '"';
    if (world.same || ask.headers["if-none-match"] === etag) return void answer.writeHead(304).end();
    world.full++;
    answer.writeHead(200, { "content-type": "application/json", etag }).end(body);
  });
  return { world, server };
}

type World = ReturnType<typeof blueAlliance>["world"];

async function withEvent(db: Db, run: (boss: Phone, world: World, tba: { base: string; key: string }) => Promise<void>) {
  const { world, server } = blueAlliance(), { base, close } = await server, tba = { base, key: "good key" };
  try {
    const app = await makeApp(db, tba);
    await run(await app.admin(), world, tba);
  } finally {
    await close();
  }
}
const load = (boss: Phone, key = "2027test") => boss.call<Status & { error?: string }>("POST", "/api/admin/event", { key });
/** What a screen sends back when a person changed something in what it shows. */
const typedFrom = ({ key, name, starts, ends, teams, matches }: EventInfo): TypeEvent => structuredClone({
  key, name, starts, ends, teams, matches: matches.map(({ key, time, red, blue }) => ({ key, time, red, blue })),
});

onBoth("an event is loaded with its teams and matches in order and becomes the active one", db => withEvent(db, async boss => {
  const { status, body } = await load(boss, "2027TEST"), event = body.event!;
  assert.equal(status, 200);
  assert.deepEqual([event.key, event.name, event.practice, body.tba, body.loaded], ["2027test", "Test Regional", false, true, true]);
  assert.deepEqual(event.teams, [
    { number: "9971", name: "Gear Grinders" }, { number: "9972", name: "Iron Moose" }, { number: "9980B", name: "Sponsor & School" },
  ]);
  assert.deepEqual(event.matches, [
    { key: "qm1", time: 1000, red: ["9971", "9972", "9973"], blue: ["9974", "9975", "9980B"], score: { red: 0, blue: 55 } },
    { key: "qm2", time: 1300, red: ["9971", "9972", "9973"], blue: ["9974", "9975", "9976"] },
    { key: "sf1m1", time: null, red: ["9971"], blue: ["9972"] },
  ]);
  assert.deepEqual(body.events.map(e => e.key).sort(), ["2027test", "practice"]);
}));

onBoth("asking again costs nothing when nothing changed, and takes what did", db => withEvent(db, async (boss, world, tba) => {
  await load(boss);
  assert.equal(world.full, 3);
  await refreshEvent(db, tba);
  assert.deepEqual([world.asked.length, world.full], [6, 3]);
  (world.matches[1] as { predicted_time: number }).predicted_time = 1900;
  await refreshEvent(db, tba);
  assert.equal(world.full, 4);
  assert.equal((await activeEvent(db))!.matches[1]!.time, 1900);
  assert.equal((await activeEvent(db))!.teams.length, 3, "what did not change is still there");
}));

onBoth("another plan is news for the phones, and times and scores that change all day are none", db => withEvent(db, async (boss, world, tba) => {
  const news = async () => Date.parse((await boss.call<Status>("GET", "/api/admin/status")).body.changedAt!), [first, second] = world.matches as [object, object];
  await load(boss);
  const before = await news();
  Object.assign(second, { predicted_time: 1900, alliances: { red: side(["9971", "9972", "9973"], 40), blue: side(["9974", "9975", "9976"], 20) } });
  await refreshEvent(db, tba);
  assert.equal((await activeEvent(db))!.matches[1]!.time, 1900);
  assert.equal(await news(), before);
  Object.assign(first, { alliances: { red: side(["9971", "9974"]), blue: side(["9972"]) } });
  await refreshEvent(db, tba);
  assert.ok(await news() > before);
}));

onBoth("what a person typed wins over The Blue Alliance and survives every load", db => withEvent(db, async (boss, world, tba) => {
  const typed = typedFrom((await load(boss)).body.event!);
  typed.teams[0]!.name = "Gear Grinders Two";
  typed.teams.push({ number: "9999", name: "Late Entry" });
  typed.matches[1]!.red = ["9999", "9972", "9973"];
  typed.matches.push({ key: "qm3", time: 1600, red: ["1", "2", "3"], blue: ["4", "5", "6"] });
  assert.equal((await boss.call("PUT", "/api/admin/event", typed)).status, 200);
  Object.assign(world.event as object, { name: "Test Regional presented by nobody" });
  world.teams[0] = { ...(world.teams[0] as object), nickname: "Iron Moose II" };
  (world.matches[1] as { predicted_time: number }).predicted_time = 1900;
  await refreshEvent(db, tba);
  const event = (await activeEvent(db))!;
  assert.deepEqual(event.teams.map(t => t.name), [
    "Gear Grinders Two", "Iron Moose II", "Sponsor & School", "Late Entry",
  ], "what nobody typed follows the load");
  assert.equal(event.name, "Test Regional presented by nobody");
  assert.deepEqual(event.matches.map(m => [m.key, m.time, m.red[0]]), [
    ["qm1", 1000, "9971"], ["qm2", 1900, "9999"], ["qm3", 1600, "1"], ["sf1m1", null, "9971"],
  ], "and times keep moving");
  assert.deepEqual(event.matches[0]!.score, { red: 0, blue: 55 });
  await boss.call("PUT", "/api/admin/event", { ...typedFrom(event), name: "Our Regional", ends: "2027-12-31" });
  await refreshEvent(db, tba);
  const { name, starts, ends } = (await activeEvent(db))!;
  assert.deepEqual([name, starts, ends], ["Our Regional", event.starts, "2027-12-31"]);
}));

onBoth("an event can be typed by hand alone, and typing again replaces what was typed", async db => {
  const { admin } = await makeApp(db), boss = await admin();
  const event: TypeEvent = {
    key: "2027Scrimmage", name: "Scrimmage", starts: "2027-02-20", ends: "2027-02-21",
    teams: [{ number: " 9980b ", name: " Bolt " }, { number: "9971", name: "" }, { number: "9972", name: "Moose ".repeat(20) }],
    matches: [{ key: "qm2", time: null, red: ["9971"], blue: ["9980B"] }, { key: "qm1", time: 5, red: [], blue: [] }],
  };
  const first = (await boss.call<Status>("PUT", "/api/admin/event", event)).body;
  assert.equal(first.event!.key, "practice", "typing does not switch the event");
  const status = (await boss.call<Status>("PUT", "/api/admin/settings", { event: "2027scrimmage" })).body;
  const long = "Moose ".repeat(20).slice(0, 100);
  assert.deepEqual(status.event!.teams, [{ number: "9971", name: "" }, { number: "9972", name: long }, { number: "9980B", name: "Bolt" }]);
  assert.equal(status.loaded, false, "The Blue Alliance knows nothing about it");
  const { key, name, starts, ends, practice } = status.event!;
  assert.deepEqual(status.events.find(e => e.key === key), { key, name, starts, ends, practice });
  assert.deepEqual(status.event!.matches.map(m => m.key), ["qm1", "qm2"]);
  await boss.call("PUT", "/api/admin/event", { ...event, teams: [], matches: [] });
  assert.deepEqual([(await activeEvent(db))!.teams, (await activeEvent(db))!.matches], [[], []]);
  assert.equal((await boss.call("PUT", "/api/admin/settings", { event: "2099nothing" })).status, 404);
});

onBoth("an event in which reports were tried does not become a real one, or they would count", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), event = typedFrom((await activeEvent(db))!);
  const save = (more: Partial<TypeEvent>) => boss.call("PUT", "/api/admin/event", { ...event, name: "Test Regional", ...more });
  assert.equal((await save({ practice: false })).status, 200, "nothing was saved in it yet");
  assert.equal((await save({ practice: true })).status, 200);
  await (await phone()).send(await report({ auto_cycles: 9 }));
  const { status, body } = await save({ practice: false });
  assert.deepEqual([status, body.error], [
    409, "There are reports in this event that were only practice, and they would count. Save it as a new event instead.",
  ]);
  assert.equal((await activeEvent(db))!.practice, true);
  assert.equal((await save({ practice: true, name: "Practice in the gym" })).status, 200, "everything else can still change");
  assert.equal((await save({ practice: false, key: "2027testregional" })).status, 200, "and a new event is a real one from the start");
});

onBoth("only events that somebody has loaded or typed are in the list, whatever a report says", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), sent = await report({}, { event: "Finals are cancelled" });
  assert.equal((await (await phone()).send(sent)).status, 200);
  const list = async () => (await boss.call<Status>("GET", "/api/admin/status")).body.events.map(event => event.key);
  assert.deepEqual(await list(), ["practice"]);
  await boss.call("PUT", "/api/admin/event", { key: "2027test", name: "Test", starts: "2027-02-20", ends: "2027-02-20", teams: [], matches: [] });
  assert.deepEqual((await list()).sort(), ["2027test", "practice"]);
});

onBoth("the list of all events says the same as each event, and reads none of their schedules, because nobody can ever take one away", async db => {
  await makeApp(db);
  const loaded = { name: "Test Regional", starts: "2099-01-02", ends: "2099-01-03", teams: [], matches: Array.from({ length: 100 }, (_, n) => ({ key: "qm" + (n + 1), time: null, red: ["9971"], blue: ["9972"] })) };
  await db.query("insert into app.events (key, loaded, typed) values ('2099test', $1, $2), ('2099gym', null, $3)", [
    JSON.stringify(loaded), JSON.stringify({ ends: "2099-01-04", teams: [], matches: loaded.matches }), JSON.stringify({ ...loaded, name: "In the gym", starts: "2099-01-01" }),
  ]);
  let read = 0;
  const list = await eventList({ async query<R extends object>(sql: string, params?: unknown[]) {
    const rows = await db.query<R>(sql, params);
    read += JSON.stringify(rows).length;
    return rows;
  } });
  assert.deepEqual(list.map(event => event.key), ["2099test", "2099gym", "practice"]);
  for (const event of list) {
    const { key, name, starts, ends, practice } = (await eventInfo(db, event.key))!;
    assert.deepEqual(event, { key, name, starts, ends, practice });
  }
  assert.ok(read < 1000, read + " letters");
});

onBoth("a wrong event is refused with a sentence that says what to do", async db => {
  const { admin } = await makeApp(db);
  const boss = await admin();
  const good = { key: "2027a", name: "A", starts: "2027-02-20", ends: "2027-02-20", teams: [], matches: [] };
  for (const [change, sentence] of [
    [{ key: "a b" }, /can only have letters, digits/], [{ name: "" }, /Give the event a name/],
    [{ starts: "20.2.2027" }, /first and a last day/], [{ ends: "2027-02-31" }, /first and a last day/],
    [{ teams: [{ name: "No number" }] }, /Every team needs a number/], [
      { matches: [{ key: "Q14", red: [], blue: [] }] }, /called qm14, sf3m1 or f1m2, not Q14/,
    ], [{ matches: [{ key: "qm1", red: "9971", blue: [] }] }, /teams of both alliances/],
    [{ teams: Array.from({ length: 201 }, (_, n) => ({ number: String(n + 1), name: "" })) }, /200 teams and 500 matches at most/],
    [{ matches: Array.from({ length: 501 }, (_, n) => ({ key: "qm" + (n + 1), red: [], blue: [] })) }, /200 teams and 500 matches at most/],
  ] as const) {
    const { status, body } = await boss.call("PUT", "/api/admin/event", { ...good, ...change });
    assert.equal(status, 400);
    assert.match(body.error, sentence);
  }
});

onBoth("trouble with The Blue Alliance is a sentence and never costs what was loaded", db => withEvent(db, async (boss, world, tba) => {
  await load(boss);
  const before = await activeEvent(db);
  world.down = true; // a page to sign in answers 200 too
  assert.match((await load(boss)).body.error!, /does not answer\. Try again in a minute/);
  world.down = false;
  world.matches = [];
  await refreshEvent(db, tba);
  assert.deepEqual((await activeEvent(db))!.matches, before!.matches, "an empty list after a full one is a hiccup");
  world.teams = [null];
  assert.match((await load(boss)).body.error!, /something this server cannot read/);
  assert.match((await load(boss, "2027nope")).body.error!, /does not know this event/);
  assert.match((await load(boss, "../x")).body.error!, /not the key of an event/);
  assert.deepEqual((await activeEvent(db))!.teams, before!.teams);
  tba.key = "old key";
  assert.match((await load(boss)).body.error!, /does not accept the key of this server/);
}));

onBoth("nonsense from The Blue Alliance is refused as a whole, and the schedule stays as it was", db => withEvent(db, async (boss, world) => {
  await load(boss);
  const before = await activeEvent(db), good = { event: world.event, teams: world.teams, matches: world.matches };
  const deep = JSON.parse("[".repeat(3000) + "]".repeat(3000)), days = { start_date: "2027-02-20", end_date: "2027-02-21" };
  for (const nonsense of [
    { event: [] }, { event: {} }, { event: 5 }, { event: "hello" },
    { event: { ...days, name: 5 } }, { event: { ...days, name: "Test", start_date: "soon" } },
    { teams: { Error: "Try later" } }, { teams: "x" }, { teams: [{}, 5, null] },
    { matches: 5 }, { matches: [{ key: "2027test_qm1" }] }, { matches: deep },
  ]) {
    Object.assign(world, good, nonsense);
    const { status, body } = await load(boss);
    assert.deepEqual([status, body.error], [
      502, "The Blue Alliance sent something this server cannot read. Try again later, or type teams and matches by hand.",
    ], JSON.stringify(nonsense).slice(0, 100));
  }
  assert.deepEqual({ ...(await activeEvent(db)), updatedAt: "" }, { ...before, updatedAt: "" });
  Object.assign(world, good);
  await db.query("update app.events set etags = '{}', loaded = null where key = '2027test'");
  world.same = true; // "the same as last time", although nobody asked before
  assert.match((await load(boss)).body.error!, /does not answer/);
}));

onBoth("one odd line from The Blue Alliance does not cost the others", db => withEvent(db, async (boss, world) => {
  world.teams = [
    { key: "frc9971", nickname: { a: 1 }, name: "School" }, { key: "frc" }, { key: 5 }, null, { key: "frc" + "9".repeat(40), nickname: "Long" },
  ];
  const line = (key: string, more = {}) => match(key, 1000, ["9971"], ["9972"], more);
  world.matches = [
    line("qm1", { predicted_time: "soon" }),
    line("qm2", { time: {}, alliances: { red: side(["9971"], null), blue: side(["9972"], null) } }),
    line("qm3", { alliances: { red: side(["9971"], "12"), blue: side(["9972"], 3) } }),
    line("qm4", { alliances: { red: { team_keys: [5] }, blue: side([]) } }), line("qm5", { alliances: null }), line("final"), { key: 5 }, null,
  ];
  const event = (await load(boss)).body.event!;
  assert.deepEqual(event.teams, [{ number: "9971", name: "School" }]);
  assert.deepEqual(event.matches, [
    { key: "qm1", time: 1000, red: ["9971"], blue: ["9972"] },
    { key: "qm2", time: null, red: ["9971"], blue: ["9972"] }, // no score stands for "not played yet" as well
    { key: "qm3", time: 1000, red: ["9971"], blue: ["9972"] },
  ]);
}));

onBoth("without a key the server says so and asks nobody", async db => {
  const { admin } = await makeApp(db), answer = await load(await admin());
  assert.equal(answer.status, 409);
  assert.match(answer.body.error!, /has no key for The Blue Alliance\. Set TBA_KEY on it, or type teams and matches by hand/);
});

onBoth("only an event that is going on is refreshed", db => withEvent(db, async (boss, world, tba) => {
  await refreshEvent(db, tba);
  assert.deepEqual(world.asked, [], "the practice event is not known over there");
  await load(boss);
  await refreshEvent(db, tba, Date.now() + 5 * 86_400_000);
  await refreshEvent(db, tba, Date.now() - 5 * 86_400_000);
  assert.equal(world.asked.length, 3);
}));
