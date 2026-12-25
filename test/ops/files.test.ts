// Dockerfile, compose.yaml, .env.example and deploy.sh repeat a few things that stand in the code. They have to stay the same.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { makeDump } from "../../src/server/backup/dumps.ts";
import { tempFolder } from "../help/app.ts";

const read = (name: string) => readFileSync(name, "utf8");
const compose = read("compose.yaml"), example = read(".env.example"), deploy = read("deploy.sh"), dockerfile = read("Dockerfile");
const all = (text: string, pattern: RegExp) => [...new Set([...text.matchAll(pattern)].map(found => found[1]!))].sort();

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
