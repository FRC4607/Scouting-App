// What the environment may say, and that development never gets near the real server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readConfig } from "../../src/server/config.ts";

const REAL = {
  DATABASE_URL: "postgres://scout:geheim@db:5432/scouting", PUBLIC_URL: "https://scouting.example.org/", TOOLS_PASSWORD: "tools-geheim",
  BACKUP_URL: "https://files.example.org/dav/", BACKUP_USER: "backup", BACKUP_PASSWORD: "backup-geheim", DATA_DIR: "/srv/data",
  TBA_KEY: "key",
};

test("the real server takes its settings from the environment", () => {
  assert.deepEqual(readConfig(REAL, false), {
    dev: false, database: REAL.DATABASE_URL, publicUrl: "https://scouting.example.org", data: "/srv/data", port: 8080, tbaKey: "key",
    toolsPassword: "tools-geheim",
    backup: { url: "https://files.example.org/dav", user: "backup", password: "backup-geheim" },
  });
});

test("development uses its own database and folder, whatever the environment says", () => {
  const config = readConfig(REAL, true);
  assert.deepEqual(config, {
    dev: true, database: null, publicUrl: "http://localhost:5173", data: "data/dev", port: 5173, tbaKey: "key", toolsPassword: null,
    backup: null,
  });
  assert.doesNotMatch(JSON.stringify(config), /geheim|example\.org/);
  assert.equal(readConfig({ ...REAL, DEV_DATABASE_URL: "postgres://localhost/mine" }, true).database, "postgres://localhost/mine");
});

test("one sentence says what is missing", () => {
  assert.throws(() => readConfig({}, false), { message: /^Set DATABASE_URL and PUBLIC_URL before/ });
  assert.throws(() => readConfig({ ...REAL, PUBLIC_URL: "" }, false), { message: /^Set PUBLIC_URL before/ });
  assert.doesNotThrow(() => readConfig({}, true));
});

test("a wrong value is explained and never repeated, because it may hold a password", () => {
  for (const [name, value] of [
    ["DATABASE_URL", "postgres://scout:geheim#1@db"], ["DATABASE_URL", "mysql://scout:geheim@db/x"],
    ["PUBLIC_URL", "http://scouting.example.org"], ["PUBLIC_URL", "scouting"], ["PUBLIC_URL", "https://example.org/scouting"],
    ["BACKUP_URL", "https://backup:geheim@files.example.org"], ["BACKUP_URL", "files"], ["PORT", "http"],
  ] as const) {
    assert.throws(
      () => readConfig({ ...REAL, [name]: value }, false),
      (e: Error) => e.message.startsWith(name) && !/geheim/.test(e.message) && !/[\n]/.test(e.message), name + " " + value,
    );
  }
});
