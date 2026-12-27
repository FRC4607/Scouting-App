// A new version of the app: it is offered on the Scout screen only, and it never reloads an open form.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { chipSays, join, named, newVersionWaits, press, reportsBy, shows, storeApp, title } from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

/** The scout looks at another app and comes back. That is when this one looks for updates. */
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
const release = (page: Page) => page.evaluate(() => document.querySelector<HTMLMetaElement>("meta[name=release]")?.content ?? "first");
const offer = (page: Page) => page.getByRole("heading", { name: "A new version of the app is ready" });
/** Resolves when the app has looked whether there is a new version, because the browser answers one question after the other. */
const looked = (page: Page) => page.evaluate(async () => {
  await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
  await caches.match("/index.html");
});

test("a new version waits while a form is open, is offered on the Scout screen, and starts with one tap", async () => {
  const page = await here.phone();
  await join(page, here.url, "Avery");
  await storeApp(page);
  await page.reload(); // from here on the page belongs to the service worker, as every day after the first
  await press(page, "Scout");
  await press(page, /^Q9 9978/);
  await page.getByRole("button", { name: "Teleop cycles, add one" }).click();

  await here.release("second");
  await comeBack(page);
  await newVersionWaits(page);
  await looked(page);
  assert.equal(await release(page), "first", "nothing is reloaded");
  assert.equal(await offer(page).count(), 0, "and nobody is asked in the middle of a match");
  await shows(page, ".undo small", "Teleop cycles 1");
  await press(page, "Next: Finish");
  await press(page, "Save report");

  await offer(page).waitFor();
  await press(page, /^My reports/);
  assert.equal(await offer(page).count(), 0, "only on the Scout screen");
  await press(page, "Scout");
  await named(page, "Update now").click();
  await page.waitForFunction(() => document.querySelector<HTMLMetaElement>("meta[name=release]")?.content === "second");
  await title(page, "Hi, Avery");
  await chipSays(page, "All sent");
  await looked(page);
  assert.equal(await offer(page).count(), 0);
  assert.equal((await reportsBy(here, "Avery")).length, 1);
  const { build } = await (await fetch(here.url + "/health")).json() as { build: string };
  await press(page, /^My reports/);
  await shows(page, "[aria-label='This phone']", new RegExp("App build " + build));
  await page.context().close();
});
