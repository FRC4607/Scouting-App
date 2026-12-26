// Dockerfile, compose.yaml, .env.example, deploy.sh and the README repeat a few things that stand in the code. They have to stay the same.
// And one rule of the README says where something may stand.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { makeDump } from "../../src/server/backup/dumps.ts";
import { tempFolder } from "../help/app.ts";

const read = (name: string) => readFileSync(name, "utf8");
const compose = read("compose.yaml"), example = read(".env.example"), deploy = read("deploy.sh"), dockerfile = read("Dockerfile");
const all = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(found => found[1]!))].sort();

test("only src/server/db has SQL, and only store.ts uses the storage of the phone, apart from the one exception in the README", () => {
  const code = readdirSync("src", { recursive: true, encoding: "utf8" }).map(name => name.replaceAll("\\", "/")).filter(name => /\.(ts|vue)$/.test(name));
  const having = (words: RegExp) => code.filter(name => words.test(read("src/" + name))).sort();
  const sql = having(/\b(select [^;"]*\bfrom|insert into|update app\.|delete from|(create|alter|drop) (table|view|schema|role))\b/i);
  assert.ok(sql.includes("server/db/reports.ts"));
  assert.deepEqual(sql.filter(name => name.startsWith("server/") && !name.startsWith("server/db/")), []);
  assert.deepEqual(having(/\b(indexedDB|localStorage|sessionStorage)\b/), ["app/phone/store.ts", "app/setup/event/Event.vue"]);
  assert.match(read("README.md"), /One exception:[^.]*`Event\.vue`/);
});

test("the README calls every part of Setup and the way to the guide by the words on the screen", () => {
  const readme = read("README.md"), setup = read("src/app/setup/Setup.vue");
  const named = all(readme, /\bSetup(?:,| shows)? (?:under )?([A-Z]\w+(?: and \w+)?)/g), titles = all(setup, /title: "([^"]+)"/g);
  assert.ok(named.length >= 4, named.join());
  assert.deepEqual(named.filter(name => !titles.includes(name)), []);
  assert.ok(readme.includes('open Setup and tap "' + /href="\/guide">([^<]+)</.exec(setup)![1] + '"'));
});

test("every setting the server reads gets into its container", () => {
  // DATA_DIR stands in the image, PORT stays as it is, and DEV_DATABASE_URL is for laptops.
  const wanted = all(read("src/server/config.ts"), /\b([A-Z]{2,}(?:_[A-Z]+)*_?(?:URL|KEY|USER|PASSWORD|PORT|DIR))\b/g)
    .filter(name => !["DATA_DIR", "PORT", "DEV_DATABASE_URL"].includes(name));
  assert.ok(wanted.length >= 7, wanted.join());
  const given = all(compose.slice(compose.indexOf("x-app:"), compose.indexOf("services:")), /^ {4}([A-Z_]+): /gm);
  assert.deepEqual(given, [...wanted, "TZ"].sort());
  assert.match(dockerfile, /^ENV DATA_DIR=\/data$/m);
  assert.match(compose, /- data:\/data/);
});

test("every setting in compose.yaml is explained in .env.example, and nothing else is", () => {
  const inCompose = all(compose, /\$\{([A-Z_]+)[:}]/g).filter(name => name !== "COMPOSE_PROJECT_NAME");
  assert.deepEqual(all(example, /^(?:# )?([A-Z_]+)=/gm).filter(name => name !== "COMPOSE_PROFILES"), inCompose);
  assert.deepEqual(all(example, /^([A-Z_]+)=/gm), all(compose, /\$\{([A-Z_]+):\?/g), "what is needed stands there without a #");
});

test("the example holds no real password", () => {
  for (const [, name, value] of example.matchAll(/^(?:# )?([A-Z_]*(?:PASSWORD|KEY))=(.*)$/gm)) assert.equal(value, "", name);
});

test("no file with a password gets into git, also none that the old app has left here", () => {
  const folder = tempFolder(), git = (...args: string[]) => execFileSync("git", args, { cwd: folder, encoding: "utf8", stdio: "pipe" });
  const secret = [".env", ".env.local", "imageServerConfig.ts", "backend/knexfile.ts", "data/backups/scouting.dump"];
  writeFileSync(join(folder, ".gitignore"), read(".gitignore"));
  git("init", "--quiet");
  assert.deepEqual(git("check-ignore", ...secret).trim().split("\n"), secret);
  assert.throws(() => git("check-ignore", ".env.example"), "the example belongs into git");
});

test("the database, the programs that save it and the checks all have the same version", () => {
  const [client] = all(dockerfile, /postgresql-client-(\d+)/g);
  assert.deepEqual(all(compose + read(".github/workflows/check.yml"), /image: postgres:(\d+)/g), [client]);
});

test("a dump that deploy.sh makes can be restored like one of the server", async () => {
  let flags: string[] = [];
  await assert.rejects(makeDump({ address: "", data: tempFolder(), run: async (_, args) => { flags = args; } }, "x.dump"));
  const shared = flags.filter(flag => !flag.startsWith("--file="));
  assert.ok(shared.length >= 4);
  for (const flag of shared) assert.ok(new RegExp("pg_dump .*" + flag).test(deploy), flag);
});
