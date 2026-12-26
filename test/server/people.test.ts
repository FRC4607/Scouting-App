// Joining, the team code, the cookie, personal links, and who may do and see what.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bundle, Status } from "../../src/shared/api.ts";
import { uuid } from "../../src/shared/text.ts";
import { makeInvite } from "../../src/server/db/people.ts";
import { saveSetting, setting } from "../../src/server/db/settings.ts";
import { makeTeamCode, plainCode, showCode, slowDown } from "../../src/server/signin.ts";
import { held, makeApp, Phone } from "../help/app.ts";
import { onBoth } from "../help/db.ts";

test("a team code has no letters that look alike and can be typed any way", () => {
  const codes = Array.from({ length: 200 }, makeTeamCode);
  assert.ok(codes.every(code => /^[CDFGHJKMNPQRTVWXY34679]{8}$/.test(code)));
  assert.equal(new Set(codes).size, codes.length);
  assert.equal(showCode("DEMODEMO"), "DEMO-DEMO");
  for (const typed of ["DEMO-DEMO", "demodemo", " demo demo ", "Demo–Demo"]) assert.equal(plainCode(typed), "DEMODEMO");
});

onBoth("a phone joins with the team code in any spelling and stays signed in for 400 days", async db => {
  const { app } = await makeApp(db);
  await saveSetting(db, "teamCode", "CDFG3467");
  for (const code of ["CDFG-3467", "cdfg3467", " cdfg 3467 "]) {
    const phone = new Phone(app), body = { code, name: "  Avery ", installation: uuid(), sameName: true };
    const joined = await phone.call("POST", "/api/join", body);
    assert.equal(joined.status, 200, code);
    const { device, installation, ...me } = joined.body;
    assert.deepEqual([me, typeof device, typeof installation], [{ name: "Avery", admin: false, adminUntil: null }, "string", "string"]);
    assert.match(joined.headers.get("set-cookie")!, /^device=[^;]+; Max-Age=34560000; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
    assert.equal((await phone.call("GET", "/api/bundle")).status, 200);
  }
});

onBoth("the server keeps only fingerprints of cookies and links, never the secrets themselves", async db => {
  const { phone, admin } = await makeApp(db), scout = await phone(), boss = await admin(), invite = await makeInvite(db, "Priya");
  const link = (await boss.call("PUT", "/api/admin/settings", { exportKey: "new" })).body.exportKey as string;
  const everything = JSON.stringify([
    await db.query("select * from app.devices"), await db.query("select * from app.settings"), await db.query("select * from app.log"),
  ]);
  for (const secret of [scout.cookie, boss.cookie, invite].map(s => s.split(".")[1]!).concat(link)) {
    assert.ok(secret.length >= 43);
    assert.ok(!everything.includes(secret));
  }
});

onBoth("no answer ever holds the fingerprint of a secret or the installation of another phone", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin(), scout = await phone();
  await boss.call("PUT", "/api/admin/settings", { exportKey: "new" });
  await boss.call("POST", "/api/admin/invites", { name: "Priya" });
  const hidden = await db.query("select token, invite, installation from app.devices");
  const keys = (await db.query("select value from app.settings where key in ('exportKey', 'sealKey')")).map(row => row.value);
  assert.equal(keys.length, 2);
  for (const who of [boss, scout]) {
    const { body: bundle } = await who.call("GET", "/api/bundle"), { body: reply } = await who.call("POST", "/api/hello", {});
    const answers = JSON.stringify([bundle, reply, who === boss && (await who.call("GET", "/api/admin/status")).body]);
    assert.equal(bundle.me.installation, who.installation, "a phone whose storage was cleared needs its own");
    const secrets = [...hidden.flatMap(d => [d.token, d.invite, d.installation]), ...keys].filter(secret => secret && secret !== who.installation);
    for (const secret of secrets) assert.ok(!answers.includes(secret));
  }
});

onBoth("every name can be read: signs that nobody sees or that turn words round are no part of it", async db => {
  const { app, phone, admin } = await makeApp(db), code = await setting(db, "teamCode"), sign = String.fromCodePoint, nothing = sign(0x200b), turned = sign(0x202e);
  const join = async (name: string) => { const next = new Phone(app); return next.call("POST", "/api/join", { code, name, installation: next.installation }); };
  for (const name of [nothing, turned + "  ", sign(0x3164), sign(0xe0041), sign(7)]) assert.equal((await join(name)).body.error, "Type your first name.");
  assert.equal((await join(turned + "A" + nothing + "very\nM")).body.name, "Avery M");
  const mia = await phone("Mia"), boss = await admin("Sam"), named = async () => (await mia.call<Bundle>("GET", "/api/bundle")).body.me.name;
  await mia.call("POST", "/api/hello", { name: nothing });
  assert.equal(await named(), "Mia");
  await mia.call("POST", "/api/hello", { name: turned + "Theo\n" });
  assert.equal(await named(), "Theo");
  await boss.call("PUT", "/api/admin/settings", { seats: { red1: turned + "Avery", red2: nothing } });
  const day = "2027-03-06", team = { number: "9971", name: "Gear" + turned + " Grinders" };
  await boss.call("PUT", "/api/admin/event", { key: "2027test", name: turned + "Test", starts: day, ends: day, teams: [team], matches: [] });
  await boss.call("PUT", "/api/admin/settings", { event: "2027test" });
  const { seats, event } = (await mia.call<Bundle>("GET", "/api/bundle")).body;
  assert.deepEqual([seats, event!.name, event!.teams], [{ red1: "Avery" }, "Test", [{ number: "9971", name: "Gear Grinders" }]]);
});

onBoth("a first name that another phone has already is asked about once", async db => {
  const { app } = await makeApp(db), code = await setting(db, "teamCode"), first = new Phone(app), second = new Phone(app);
  const join = (phone: Phone, name: string, more = {}) =>
    phone.call("POST", "/api/join", { code, name, installation: phone.installation, ...more });
  assert.equal((await join(first, "Avery")).status, 200);
  assert.equal((await join(first, "Avery")).status, 200, "the same phone joins again");
  const { status, body } = await join(second, " avery ");
  assert.deepEqual([status, body.error], [409, "Another phone has the name avery already. If that is you as well, tap the button once more. "
    + "If not, add a letter to your name, such as avery M, or both of you are sent to the same robot."]);
  assert.equal((await join(second, "Avery M")).status, 200);
  assert.equal((await join(second, "avery", { sameName: true })).status, 200, "it is the second phone of the same scout");
});

onBoth("Setup hears how many reports are not finished on each phone, and is spared the list of all it holds", async db => {
  const { phone, admin, report } = await makeApp(db), scout = await phone("Mia"), boss = await admin(), sent = await held(await report());
  const begun = { id: "r_begun_1", form: sent.form, event: sent.event, match: "qm2", team: "9974", seat: "blue1" };
  await scout.call("POST", "/api/hello", { reports: [sent], begun: [begun, begun] });
  const mia = async () => (await boss.call<Status>("GET", "/api/admin/status")).body.devices.find(d => d.name === "Mia")!;
  assert.deepEqual([(await mia()).waiting, (await mia()).unfinished, "holds" in (await mia())], [1, 2, false]);
  assert.deepEqual((await db.query("select holds from app.devices where name = 'Mia'"))[0]!.holds, [sent, ...[begun, begun].map(one => ({ ...one, begun: true }))], "the server knows it all the same");
  for (const odd of [undefined, "many", -1, [1.5, null]]) await scout.call("POST", "/api/hello", { begun: odd });
  assert.equal((await mia()).unfinished, 0);
});

onBoth("a scout never gets the team code or the list of phones", async db => {
  const { phone, admin } = await makeApp(db);
  const code = (await (await admin()).call("GET", "/api/admin/status")).body.teamCode;
  const scout = await phone();
  assert.match(code, /^\w{4}-\w{4}$/);
  const seen = JSON.stringify([(await scout.call("GET", "/api/bundle")).body, (await scout.call("POST", "/api/hello", {})).body]);
  assert.ok(!seen.includes(code) && !seen.includes(code.replace("-", "")));
});

onBoth("a wrong code is refused with a sentence, and nothing wrong is stored", async db => {
  const { app } = await makeApp(db), phone = new Phone(app);
  for (const body of [{ code: "WRONG" }, { code: null }, {}]) {
    const answer = await phone.call("POST", "/api/join", { name: "Avery", installation: uuid(), ...body });
    assert.deepEqual([answer.status, answer.body.error], [403, "That is not the team code. Check it with an admin."]);
  }
  const code = await setting(db, "teamCode");
  assert.equal((await phone.call("POST", "/api/join", { code, name: " ", installation: uuid() })).body.error, "Type your first name.");
  assert.equal((await phone.call("POST", "/api/join", { code, name: "Avery" })).status, 400);
  for (const odd of ["code=1", "", "[]", "null", '{"a":'.repeat(3000) + "1" + "}".repeat(3000)])
    assert.equal((await phone.raw("POST", "/api/join", odd)).status, 400, odd.slice(0, 20));
  assert.deepEqual(await db.query("select id from app.devices"), []);
});

onBoth("wrong codes and links slow down everybody's next try and lock nobody out, whatever address they claim to come from", async db => {
  const { app, phone, admin } = await makeApp(db), person = { name: "x", installation: uuid() }, address = { "x-forwarded-for": "203.0.113.9" };
  const guess = (path: string, body: object) => new Phone(app).call("POST", path, { ...person, ...body }, address);
  const guesses = Array.from({ length: 6 }, (_, n) => [
    guess("/api/join", { code: "OOPS" + n }), guess("/api/admin/open", { invite: "d_1.x" + n }),
  ]);
  for (const answer of await Promise.all(guesses.flat())) assert.equal(answer.status, 403, answer.body.error);
  for (const enter of [() => phone("Mia"), () => admin("Sam")]) { // both throw when they do not get in
    const start = performance.now();
    await enter();
    assert.ok(performance.now() - start > 550, "twelve times 50 ms");
  }
  assert.equal((await db.query("select count(*) as n from app.devices"))[0]!.n, 2);
});

test("wrong codes make every try a little slower, but never more than the limit", async () => {
  const tries = slowDown(20, 100);
  const time = async () => { const start = performance.now(); await tries.wait(); return performance.now() - start; };
  assert.ok(await time() < 20);
  tries.missed(); tries.missed(); tries.missed();
  assert.ok(await time() >= 55);
  for (let n = 0; n < 1000; n++) tries.missed();
  const slowest = await time();
  assert.ok(slowest >= 95 && slowest < 400, String(slowest));
});

onBoth("without a cookie, or with a made-up one, every address but health and joining says 401", async db => {
  const { app, phone } = await makeApp(db), stranger = new Phone(app), known = await phone();
  const addresses = [
    ["GET", "/api/bundle"], ["POST", "/api/hello"], ["PUT", "/api/reports/" + uuid()], ["PUT", "/api/versions/v_1"],
    ["PUT", "/api/photos/" + uuid()], ["GET", "/api/photos/" + uuid()], ["GET", "/api/admin/status"], ["GET", "/export/match.csv"],
  ] as const;
  for (const cookie of ["", "device=nobody.secret", known.cookie.slice(0, -2) + "xx", known.cookie.split(".")[0]!]) {
    stranger.cookie = cookie;
    for (const [method, path] of addresses) {
      const answer = await stranger.call(method, path, method === "GET" ? undefined : {});
      assert.deepEqual([answer.status, answer.body], [401, { error: "Join with the team code first." }], method + " " + path);
    }
  }
  assert.equal((await stranger.call("GET", "/health")).status, 200);
});

onBoth("a scout cannot use any address for admins", async db => {
  const { phone } = await makeApp(db), scout = await phone();
  const addresses = [
    ["GET", "/api/admin/status"], ["POST", "/api/admin/event"], ["PUT", "/api/admin/event"], ["PUT", "/api/admin/settings"],
    ["POST", "/api/admin/invites"], ["DELETE", "/api/admin/devices/x"], ["GET", "/api/admin/designs/match"],
    ["POST", "/api/admin/designs"], ["DELETE", "/api/admin/designs/match"], ["PUT", "/api/admin/designs/match"], ["POST", "/api/admin/designs/match/edits"], ["POST", "/api/admin/designs/match/publish"], ["PUT", "/api/admin/fixes/" + uuid()],
    ["GET", "/export/match.csv"],
  ] as const;
  for (const [method, path] of addresses) {
    const answer = await scout.call(method, path, method === "GET" ? undefined : {});
    assert.deepEqual([answer.status, answer.body], [403, { error: "Only an admin can do this." }], method + " " + path);
  }
});

onBoth("a personal link works once, and only the phone that opened it may repeat that", async db => {
  const { app } = await makeApp(db), invite = await makeInvite(db, "Priya"), laptop = new Phone(app), other = new Phone(app);
  const open = (phone: Phone, text = invite) => phone.call("POST", "/api/admin/open", {
    invite: text, name: "Priya", installation: phone.installation,
  });
  const { name, admin } = (await open(laptop)).body;
  assert.deepEqual([name, admin], ["Priya", true]);
  assert.equal((await laptop.call("GET", "/api/admin/status")).status, 200);
  assert.equal((await open(other)).status, 403);
  assert.equal((await open(laptop)).status, 200, "the answer may have been lost");
  assert.equal((await laptop.call("GET", "/api/admin/status")).status, 200);
  for (const wrong of [
    "", "nothing", invite.slice(0, -1), invite.split(".")[0] + ".", "." + invite.split(".")[1],
  ]) assert.equal((await open(other, wrong)).status, 403, wrong);
});

onBoth("an admin who has the name of somebody else is asked about it once, or nobody could tell their changes apart", async db => {
  const { app, phone } = await makeApp(db), invite = await makeInvite(db, "Mia"), laptop = new Phone(app);
  await phone("Mia");
  const open = (more = {}) => laptop.call("POST", "/api/admin/open", { invite, name: "mia ", installation: laptop.installation, ...more });
  const { status, body } = await open();
  assert.deepEqual([status, body.error], [409, "Another device has the name mia already. If that is you as well, tap the button once more. "
    + "If not, add a letter to your name, such as mia M, or nobody can tell your changes from theirs."]);
  assert.equal((await open({ sameName: true })).status, 200, "the link was not used up by the question");
});

onBoth("the phone that opened a personal link is an admin again when it opens the link once more", async db => {
  const { app } = await makeApp(db), invite = await makeInvite(db, "Priya"), laptop = new Phone(app), { installation } = laptop;
  const open = () => laptop.call("POST", "/api/admin/open", { invite, name: "Priya", installation });
  await open();
  laptop.cookie = ""; // the browser lost it, and the person joined with the team code
  await laptop.call("POST", "/api/join", { code: await setting(db, "teamCode"), name: "Priya", installation });
  assert.equal((await laptop.call("GET", "/api/admin/status")).status, 403);
  assert.equal((await open()).body.admin, true);
  assert.equal((await laptop.call("GET", "/api/admin/status")).status, 200);
});

onBoth("a personal link ends after three days", async db => {
  const { app } = await makeApp(db), invite = await makeInvite(db, "Priya"), laptop = new Phone(app);
  const [row] = await db.query("select invite_ends from app.devices");
  const days = (Date.parse(row!.invite_ends) - Date.now()) / 86_400_000;
  assert.ok(days > 2.9 && days < 3.1);
  await db.query("update app.devices set invite_ends = now() - interval '1 second'");
  assert.equal((await laptop.call("POST", "/api/admin/open", { invite, name: "Priya", installation: laptop.installation })).status, 403);
});

onBoth("a phone that joins again keeps its place, and its old cookie stops working", async db => {
  const { app, phone } = await makeApp(db), scout = await phone("Avery"), old = scout.cookie;
  await scout.call("POST", "/api/join", { code: await setting(db, "teamCode"), name: "Avery B", installation: scout.installation });
  assert.equal((await db.query("select count(*) as n from app.devices"))[0]!.n, 1);
  assert.equal((await scout.call("GET", "/api/bundle")).body.me.name, "Avery B");
  const thief = new Phone(app);
  thief.cookie = old;
  assert.equal((await thief.call("GET", "/api/bundle")).status, 401);
});

onBoth("somebody else can take over a phone without the team code, and an odd name changes nothing", async db => {
  const { phone, admin } = await makeApp(db), scout = await phone("Avery"), boss = await admin("Sam");
  const hello = (who: typeof scout, name: unknown) => who.call("POST", "/api/hello", { name, reports: [], photos: [], versions: [] });
  const { tag } = (await hello(scout, " Mia ")).body, bundle = (await scout.call("GET", "/api/bundle")).body;
  assert.deepEqual([bundle.me.name, bundle.tag], ["Mia", tag], "the phone can see by the tag that it has the newest bundle");
  for (const odd of [undefined, null, 7, "", "  ", "x".repeat(41)]) await hello(scout, odd);
  await hello(boss, "Priya");
  const { devices } = (await boss.call("GET", "/api/admin/status")).body as Status;
  assert.deepEqual(devices.map(d => [d.name, d.admin]), [["Priya", true], ["Mia", false]]);
});

onBoth("the team code never makes anybody an admin, not even with the installation of one", async db => {
  const { app, admin } = await makeApp(db), boss = await admin(), code = await setting(db, "teamCode"), thief = new Phone(app);
  assert.equal(
    (await boss.call("POST", "/api/join", { code, name: "Sam", installation: boss.installation })).body.admin, true,
    "still signed in, so it stays an admin",
  );
  thief.installation = boss.installation;
  assert.equal((await thief.call("POST", "/api/join", { code, name: "Sam", installation: boss.installation })).body.admin, false);
  assert.equal((await thief.call("GET", "/api/admin/status")).status, 403);
});

onBoth("a removed phone is out at once, and nobody removes the device in their own hand", async db => {
  const { phone, admin } = await makeApp(db), boss = await admin(), scout = await phone("Mia");
  const devices = (await boss.call("GET", "/api/admin/status")).body.devices as { id: string; name: string }[];
  const id = (name: string) => devices.find(d => d.name === name)!.id;
  assert.equal((await boss.call("DELETE", "/api/admin/devices/" + id("Sam"))).status, 409);
  assert.deepEqual(
    (await boss.call("DELETE", "/api/admin/devices/" + id("Mia"))).body.devices.map((d: { name: string }) => d.name), ["Sam"],
  );
  assert.equal((await scout.call("GET", "/api/bundle")).status, 401);
  assert.equal((await boss.call("DELETE", "/api/admin/devices/" + id("Mia"))).status, 404);
});

onBoth("rights that end while a change is still on its way are gone when it has come", async db => {
  const { app, phone, admin } = await makeApp(db), tablet = await phone("Tablet 4"), boss = await admin(), end = "update app.devices set admin_until = now() + $1::interval where name = 'Tablet 4'";
  /** Nothing of the body comes before the server begins to read it. */
  const slowly = async (meanwhile: () => Promise<unknown>) => {
    const words = new TextEncoder().encode(JSON.stringify({ seats: { red1: "Mia" } })), headers = { "cookie": tablet.cookie, "content-length": String(words.length) };
    const body = new ReadableStream({ async pull(sending) { await meanwhile(); sending.enqueue(words); sending.close(); } }, { highWaterMark: 0 });
    return (await app.request("/api/admin/settings", { method: "PUT", body, duplex: "half", headers } as RequestInit)).status;
  };
  await db.query(end, ["1 hour"]);
  assert.equal(await slowly(() => db.query(end, ["-1 second"])), 403);
  assert.deepEqual((await boss.call<Status>("GET", "/api/admin/status")).body.seats, {});
  await db.query(end, ["1 hour"]);
  assert.equal(await slowly(async () => {}), 200);
});

onBoth("another web page cannot change anything, our own pages and programs can", async db => {
  const { phone } = await makeApp(db);
  const scout = await phone();
  const hello = (headers: Record<string, string>) => scout.call("POST", "/api/hello", {}, headers);
  const outside: Record<string, string>[] = [
    { "sec-fetch-site": "cross-site" }, { "sec-fetch-site": "same-site" },
    { "sec-fetch-site": "cross-site", origin: "https://scouting.test" }, { origin: "https://evil.example" },
    { origin: "null" }, { origin: "https://scouting.test.evil.example" },
  ];
  const ours: Record<string, string>[] = [
    {}, { "sec-fetch-site": "same-origin" }, { origin: "https://scouting.test" },
    { origin: "http://192.168.1.5:5173", host: "192.168.1.5:5173" },
  ];
  for (const headers of outside) assert.deepEqual([(await hello(headers)).status, headers], [403, headers]);
  for (const headers of ours) assert.deepEqual([(await hello(headers)).status, headers], [200, headers]);
  assert.equal(
    (await scout.call("GET", "/api/bundle", undefined, { "sec-fetch-site": "cross-site" })).status, 200,
    "reading changes nothing, and other pages cannot see the answer",
  );
});

onBoth("a shared tablet can be an admin for two hours, cannot make others admins, and gives it back", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin("Sam"), tablet = await phone("Tablet 4"), scout = await phone("Mia");
  const idOf = async (name: string) => (await boss.call<Status>("GET", "/api/admin/status")).body.devices.find(device => device.name === name)!.id;
  const me = async () => (await tablet.call<Bundle>("GET", "/api/bundle")).body.me, id = await idOf("Tablet 4");
  const lend = (who: Phone, lend: unknown, device = id) => who.call<Status>("PUT", "/api/admin/devices/" + device, { lend });
  assert.equal((await lend(scout, true)).status, 403);
  const { body } = await lend(boss, true), until = body.devices.find(device => device.id === id)!.adminUntil!;
  assert.ok(Math.abs(Date.parse(until) - Date.now() - 2 * 3600_000) < 60_000);
  assert.deepEqual([(await me()).admin, (await me()).adminUntil], [true, until]);
  assert.equal((await tablet.call("GET", "/api/admin/status")).status, 200);
  assert.equal((await tablet.call("POST", "/api/admin/invites", { name: "Me" })).status, 403);
  assert.equal((await lend(tablet, true, await idOf("Mia"))).status, 403);
  await boss.call("POST", "/api/admin/invites", { name: "Lena" });
  const remove = async (name: string) => (await tablet.call("DELETE", "/api/admin/devices/" + await idOf(name))).status;
  assert.deepEqual([await remove("Sam"), await remove("Lena"), await remove("Mia")], [403, 403, 200], "nobody loses the rights of an admin to a tablet that only has them for a while");
  for (const exportKey of ["new", "off"]) assert.equal((await tablet.call("PUT", "/api/admin/settings", { exportKey })).status, 403, "and no link stays behind");
  await tablet.call("POST", "/api/join", { code: await setting(db, "teamCode"), name: "Tablet 4", installation: tablet.installation });
  assert.equal((await me()).admin, false, "whoever joins again begins as a scout, and not as an admin for good");

  await lend(boss, true);
  assert.deepEqual([(await tablet.call("POST", "/api/leave", {})).body.admin, (await me()).admin], [false, false]);
  await lend(boss, true);
  await db.query("update app.devices set admin_until = now() - interval '1 second' where id = $1", [id]);
  assert.deepEqual([(await me()).admin, (await tablet.call("GET", "/api/admin/status")).status], [false, 403], "after two hours it is over by itself");
  for (const [device, what, status] of [[await idOf("Sam"), true, 404], ["d_nothing", true, 404], [id, "yes", 400]] as const) assert.equal((await lend(boss, what, device)).status, status);
  assert.equal((await boss.call("POST", "/api/leave", {})).status, 409);
});
