// A new version of the app: it is offered on the Scout screen only, and it never reloads an open form.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { chipSays, join, named, press, reportsBy, shows, title } from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";

const here = stage({ port: 5343 });
after(() => assert.deepEqual(here.problems, []));

const isStored = (page: Page) => page.locator("li", { hasText: "App stored on this phone" }).getByText("is done").waitFor({ state: "attached" });
/** The scout looks at another app and comes back. That is when this one looks for updates. */
const comeBack = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); });
const release = (page: Page) => page.evaluate(() => document.querySelector<HTMLMetaElement>("meta[name=release]")?.content ?? "first");
const offer = (page: Page) => page.getByRole("heading", { name: "A new version of the app is ready" });

test("a new version waits while a form is open, is offered on the Scout screen, and starts with one tap", async () => {
  const page = await here.phone();
  await join(page, here.url, "Avery");
  await press(page, /^My reports/);
  await isStored(page);
  await page.reload(); // from here on the page belongs to the service worker, as every day after the first
  await press(page, "Scout");
  await press(page, /^Q9 9978/);
  await page.getByRole("button", { name: "Teleop cycles, add one" }).click();

  await here.release("second");
  await comeBack(page);
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  await page.waitForTimeout(500);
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
  await page.waitForTimeout(300);
  assert.equal(await offer(page).count(), 0);
  assert.equal((await reportsBy(here, "Avery")).length, 1);
  const { build } = await (await fetch(here.url + "/health")).json() as { build: string };
  await press(page, /^My reports/);
  await shows(page, "[aria-label='This phone']", new RegExp("App build " + build));
  await page.context().close();
});
