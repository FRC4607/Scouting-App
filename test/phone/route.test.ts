// The address bar: ordinary links, Back, and what is left to the browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { stage } from "../help/phone/stage.ts";

const { begin } = stage(5328);
const path = (page: Page) => page.evaluate(() => [window.phone.path.value, location.pathname + location.search + location.hash]);

test("an ordinary link changes the screen without loading the page, and Back works", async () => {
  const { page } = await begin();
  await page.evaluate(() => {
    document.title = "same page";
    document.body.insertAdjacentHTML("beforeend", '<a href="/teams/9971">A screen</a>');
  });
  await page.click("text=A screen");
  assert.deepEqual(await path(page), ["/teams/9971", "/teams/9971"]);
  await page.evaluate(() => window.phone.go("/open?from=home#abc"));
  assert.deepEqual(await path(page), ["/open", "/open?from=home#abc"]);
  await page.goBack();
  assert.deepEqual(await path(page), ["/teams/9971", "/teams/9971"]);
  await page.goBack();
  assert.deepEqual([await path(page), await page.title()], [["/", "/"], "same page"]);
});

test("going to the screen that is open adds nothing to Back", async () => {
  const { page } = await begin();
  await page.evaluate(() => { for (let n = 0; n < 5; n++) window.phone.go("/teams"); });
  await page.goBack();
  assert.deepEqual(await path(page), ["/", "/"]);
});

test("downloads, other places and clicks with a key are left to the browser", async () => {
  const { page } = await begin();
  const left = await page.evaluate(() => {
    const isLeft = (change: (a: HTMLAnchorElement) => void, more: MouseEventInit = {}) => {
      const link = document.createElement("a"), event = new MouseEvent("click", { bubbles: true, cancelable: true, ...more });
      link.href = "/teams";
      change(link);
      let left = false;
      addEventListener("click", e => { left = !e.defaultPrevented; e.preventDefault(); }, { once: true }); // after the app's own listener
      document.body.append(link);
      link.dispatchEvent(event);
      return left;
    };
    const to = (href: string) => (a: HTMLAnchorElement) => { a.href = href; };
    return {
      "an ordinary link": isLeft(() => {}),
      "a table": isLeft(to("/export/match.csv?event=x")),
      "a photo": isLeft(to("/api/photos/1")),
      "a file": isLeft(to("/icons/icon-192.png")),
      "another place": isLeft(to("https://example.org/teams")),
      "a new tab": isLeft(a => { a.target = "_blank"; }),
      "a download": isLeft(a => { a.download = ""; }),
      "with Ctrl": isLeft(() => {}, { ctrlKey: true }),
      "the middle button": isLeft(() => {}, { button: 1 }),
    };
  });
  const { "an ordinary link": ordinary, ...others } = left;
  assert.equal(ordinary, false);
  assert.deepEqual(Object.entries(others).filter(([, isLeft]) => !isLeft), []);
});
