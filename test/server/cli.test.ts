// The commands for the terminal: everything the app cannot do for itself, or not yet.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import type { DesignFile } from "../../src/shared/api.ts";
import { fileText } from "../../src/shared/formfile.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { dumpFolder } from "../../src/server/backup/dumps.ts";
import { runCommand, type CommandParts } from "../../src/server/cli.ts";
import { readConfig, type Config } from "../../src/server/config.ts";
import type { Db } from "../../src/server/db/open.ts";
import { counter, fix, itemByColumn, makeApp, Phone, tempFolder } from "../help/app.ts";
import { secondMachine, standIn } from "../help/backup.ts";
import { onBoth } from "../help/db.ts";

const ENV = { DATABASE_URL: "postgres://u:p@localhost/scouting", PUBLIC_URL: "https://scouting.test" };

/** Runs commands like in a terminal and gives what they print. */
async function terminal(db: Db, change: Partial<Config> = {}) {
  const app = await makeApp(db), printed: string[] = [], config = { ...readConfig(ENV, false), data: app.data, ...change };
  const parts: CommandParts = {
    db, config, run: standIn(db), tba: { base: "http://127.0.0.1:1", key: null }, print: text => void printed.push(text),
  };
  const run = async (...words: string[]) => { printed.length = 0; await runCommand(words, parts); return printed.join("\n"); };
  return { ...app, run };
}

onBoth("admin prints a link that makes somebody an admin", async db => {
  const { app, run } = await terminal(db), said = await run("admin", "Sam"), [, page, invite] = /^(\S+)#(\S+)\n/.exec(said)!;
  assert.equal(page, "https://scouting.test/open");
  const laptop = new Phone(app);
  assert.equal((await laptop.call("POST", "/api/admin/open", { invite, name: "Sam", installation: laptop.installation })).body.admin, true);
  await assert.rejects(run("admin"), /Say for whom the link is/);
});

onBoth("a form can be printed, changed in a file and published again", async db => {
  const { run, design } = await terminal(db), file = join(tempFolder(), "match.json"), printed = await run("form", "match");
  assert.match(printed, /^[\x00-\x7f]*$/, "a terminal that does not know every letter cannot spoil it");
  assert.deepEqual(JSON.parse(printed), (await design("match")).live.doc);
  assert.equal(
    JSON.stringify(Object.keys(JSON.parse(printed).pages[0].items[0])), '["id","type","label","width","column","set"]',
    "in the order in which people read it",
  );
  const doc = JSON.parse(printed) as FormDoc;
  doc.pages[0]!.items.push(counter("q_climb01", "Climb"));
  for (const [n, content] of [JSON.stringify(doc), String.fromCharCode(0xfeff) + JSON.stringify({ ...doc, title: "Match 2" })].entries()) {
    writeFileSync(file, content);
    assert.match(await run("publish", "match", file), new RegExp("match version " + (n + 2) + " is live\\.$"));
  }
  const wide = String.fromCharCode(0xfeff) + JSON.stringify({ ...doc, title: "Match 3" });
  writeFileSync(file, Buffer.from(wide, "utf16le")); // what > does in Windows PowerShell
  assert.match(await run("publish", "match", file), /Renamed the form: Match 2 is now Match 3\. Text only\.\nmatch version 4 is live\./);
  assert.deepEqual(await db.query("select climb from match_reports"), [], "the table has followed, or it would not know this column");
});

onBoth("publishing new words needs --same, and what is wrong is listed", async db => {
  const { run, design, phone, report } = await terminal(db);
  const file = join(tempFolder(), "match.json");
  const doc = structuredClone((await design("match")).live.doc) as FormDoc;
  await (await phone()).send(await report({ driver_rank: 3 }));
  itemByColumn(doc, "driver_rank").label = "Driver skill";
  writeFileSync(file, JSON.stringify(doc));
  await assert.rejects(
    run("publish", "match", file), /Nothing was published yet[^]*Driver rank is now Driver skill \(1 answer\)[^]*--same/,
  );
  assert.equal((await design("match")).live.number, 1);
  assert.match(await run("publish", "match", file, "--same"), /match version 2 is live/);
  itemByColumn(doc, "driver_rank").type = "text";
  writeFileSync(file, JSON.stringify(doc));
  await assert.rejects(run("publish", "match", file, "--same"), /Nothing was published:\n[^]*cannot turn from rating into text/);
  writeFileSync(file, "{ not json");
  await assert.rejects(run("publish", "match", file), /This file is damaged or is not a form/);
  await assert.rejects(run("publish", "match", join(tempFolder(), "nothing.json")), /There is no file/);
  await assert.rejects(run("form", "nothing"), /no form called nothing/);
});

onBoth("a file from the editor can be published too, but not over a version it does not know, and not over another form", async db => {
  const { run, admin, design } = await terminal(db), file = join(tempFolder(), "match-version-1.json"), boss = await admin();
  const text = fileText((await boss.call<DesignFile>("GET", "/api/admin/designs/match")).body);
  writeFileSync(file, text.replace('"title": "Match"', '"title": "Matches"'));
  await assert.rejects(run("publish", "pit", file), /This is the file of another form, called match\./);
  assert.match(await run("publish", "match", file), /Renamed the form: Match is now Matches\. Text only\.\nmatch version 2 is live\./);
  writeFileSync(file, text);
  await assert.rejects(run("publish", "match", file), /Nothing was published:\n  Version 2 was published in between, by Command line\./);
  assert.equal((await design("match")).live.number, 2);
  await assert.rejects(run("publish", "quick", file), /Nothing was published:\n  Auto cycles and 5 more questions belong to the form Matches\./);
});

onBoth("a new form gets its own table with its first publish", async db => {
  const { run } = await terminal(db), file = join(tempFolder(), "cage.json");
  writeFileSync(file, JSON.stringify({
    kind: "form", title: "Cage", about: "team",
    pages: [{ id: "p_cage", title: "Cage", items: [{ id: "q_cage1", type: "yesno", label: "Deep cage?", width: "full", set: {} }] }],
  }));
  assert.match(await run("publish", "cage", file), /First version: Cage\. It has no answers yet\.\ncage version 1 is live\./);
  assert.deepEqual(await db.query("select deep_cage from cage_reports"), []);
});

onBoth("backup and restore work from the terminal, and a restore can be undone, also after a second one", async db => {
  const second = await secondMachine();
  try {
    const { run, data, phone, admin, report } = await terminal(db, { backup: second.place }), scout = await phone(), boss = await admin(), sent = await report();
    const reports = async () => (await db.query("select count(*) as n from app.reports"))[0]!.n;
    assert.equal(await run("backup"), "Saved, here and on the second machine.");
    await scout.send(sent);
    await fix(boss, sent, "team", "9972", "9971");
    for (const id of ["e_00000001", "e_00000002"]) await boss.call("POST", "/api/admin/designs/match/edits", { edits: [{ id, do: "set", part: "", key: "title", to: id }] });
    const dump = join(dumpFolder(data), [...second.files.keys()].find(f => f.startsWith("backups/"))!.slice(8));
    const said = await run("restore", dump);
    const undo = /^What was here before is in (.+\.dump)\. Restore that file to undo this\.$/m.exec(said)![1]!;
    assert.match(said, /^The backup is back\. It has 0 reports\.\n0 photos came from the second machine\. 0 are /);
    assert.match(said, /^It does not have 1 correction and 2 changes in the editor that came after it\. No phone brings them back, so make them again\.$/m);
    assert.doesNotMatch(await run("restore", dump), /does not have/); // once more, as it happens in a hurry
    assert.equal(await reports(), 0);
    assert.match(await run("restore", undo), /^The backup is back\. It has 1 report, the last one from \d{4}-\d\d-\d\d \d\d:\d\d UTC\.\n/);
    assert.equal(await reports(), 1);
    second.state.mood = "full";
    await assert.rejects(run("backup"), /It answered 507/);
    await assert.rejects(run("restore"), /Say which file/);
  } finally {
    await second.close();
  }
});

onBoth("a word nobody knows shows the list of commands, and trouble comes as a sentence", async db => {
  const { run } = await terminal(db);
  await assert.rejects(run("help"), /^Error: Commands:\n  admin <name>/);
  await assert.rejects(run("event", "2027ilch"), /This server has no key for The Blue Alliance/);
  const dev = await terminal(db, readConfig({}, true));
  await assert.rejects(dev.run("backup"), /Development has no backup/);
});

test("the terminal command runs as a program, also in development, and ends with an error when it failed", () => {
  const cwd = tempFolder();
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } as NodeJS.ProcessEnv;
  const run = (...words: string[]) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath, [resolve("src/server/cli.ts"), ...words], { cwd, env, encoding: "utf8" },
    );
    return { status, stdout, stderr };
  };
  assert.match(run().stderr, /^Commands:/);
  assert.deepEqual([run().status, run("admin", "Sam").stderr.trim()], [
    1, "Set DATABASE_URL and PUBLIC_URL before starting the server. The README says what belongs there.",
  ]);
  const made = run("--dev", "form", "ranking");
  assert.deepEqual([made.status, made.stderr, JSON.parse(made.stdout)], [
    0, "", JSON.parse(readFileSync("src/server/start/ranking.json", "utf8")),
  ]);
  assert.ok(existsSync(join(cwd, "data/dev/db")));
});
