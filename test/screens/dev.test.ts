// Development: the same screens come from Vite inside the server, with a made-up event that is going on right now.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { after, test } from "node:test";
import type { Browser } from "playwright-core";
import { startChrome, watch } from "../help/browser.ts";
import { freePort, STOPPER } from "../help/ports.ts";
import { chipSays, countAndSave, join, press, shows, title } from "../help/screens/scout.ts";
import { shortenRests, tempFolder } from "../help/screens/stage.ts";

const PORT = await freePort(), { folder, remove } = tempFolder(), problems: string[] = [];
// Started in a folder of its own, so its database has nothing to do with the one of the person at this computer.
const server = spawn(process.execPath, ["--import", STOPPER, resolve("src/server/main.ts"), "--dev"], {
  cwd: folder, env: { ...process.env, PORT: String(PORT), DEV_DATABASE_URL: "" },
});
let said = "", chrome: Browser | undefined;
const ready = new Promise<void>((ok, no) => {
  server.stdout.on("data", part => { said += part; if (said.includes("Admin link")) ok(); });
  server.stderr.on("data", part => { said += part; });
  server.once("exit", () => no(new Error("The server ended: " + said)));
});
after(async () => {
  await chrome?.close();
  const gone = new Promise(ok => server.once("exit", ok));
  server.stdin.write("SIGTERM\n");
  await gone;
  remove();
});

test("npm run dev shows the same app: join, scout a match, and it is on the server", { timeout: 240_000 }, async () => {
  await ready;
  chrome = await startChrome();
  const page = await chrome.newPage();
  await page.addInitScript(shortenRests);
  watch(page, problems);
  await join(page, "http://localhost:" + PORT, "Avery");
  await shows(page, "[aria-label='Next match']", /^You watch Red 2/);
  await press(page, /^Q9 /);
  await countAndSave(page, 2);
  await title(page, "Hi, Avery");
  await chipSays(page, "All sent");
  await press(page, /^My reports/);
  await shows(page, "[aria-label='This phone']", /App build dev\./);
  assert.deepEqual(problems, []);
});
