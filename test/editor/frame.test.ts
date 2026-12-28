// The frame of the editor: the way to all the other forms, how saving is going, undo and redo, and the panel on a narrow screen.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { chromium, type Page } from "playwright-core";
import { savingInWords } from "../../src/app/editor/saving.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import {
  begin, brokenIn, draftOf, edit, fillPanel, inSight, itemOn, itemsOn, LAPTOP, openEditor, PHONE, pick, saved, stateOn, turnTo,
} from "../help/screens/canvas.ts";
import { faultsIn, lookNow, until } from "../help/screens/draft.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { AUTO_ID, COMMENTS_ID, TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

/* ---------- how saving is going ---------- */

test("the state of saving is said in words, whatever has happened", () => {
  const said = (now: Partial<Parameters<typeof savingInWords>[0]>) =>
    savingInWords({ changes: 0, isFirst: false, waiting: 0, isKept: true, isOnline: true, trouble: "", refused: 0, others: [], ...now });
  assert.equal(said({}), "Nothing to publish");
  assert.equal(said({ changes: 1 }), "1 change saved, not published");
  assert.equal(said({ changes: 3 }), "3 changes saved, not published");
  assert.equal(said({ changes: 3, waiting: 1 }), "3 changes, saving");
  assert.equal(said({ waiting: 1 }), "Saving", "what was undone has to be saved as well");
  assert.equal(said({ changes: 1, isFirst: true }), "Saved, not published", "a first version is one change, however much is in it");
  assert.equal(said({ changes: 1, isFirst: true, waiting: 2 }), "Saving");
  const gone = { changes: 3, isOnline: false, trouble: "The server does not answer. Check the signal and try again." };
  assert.equal(said({ ...gone, waiting: 2 }), "No signal. 2 changes are only on this device. They are sent by themselves.");
  assert.equal(said({ ...gone, waiting: 1 }), "No signal. 1 change is only on this device. It is sent by itself.");
  assert.equal(said(gone), "No signal. 3 changes saved, not published.");
  const refusal = "Only an admin can do this.";
  assert.equal(said({ changes: 3, waiting: 2, trouble: refusal }), refusal + " 2 changes are only on this device.");
  assert.equal(said({ changes: 2, refused: 1 }), "1 change could not be saved and was taken back. 2 changes saved, not published.");
  assert.equal(said({ refused: 3 }), "3 changes could not be saved and were taken back. Nothing to publish.");
  assert.equal(said({ changes: 2, others: ["Priya"] }), "2 changes saved, not published. Priya is working on it too.");
  assert.equal(said({ changes: 2, others: ["Priya", "Theo"] }), "2 changes saved, not published. Priya and Theo are working on it too.");
});

/* ---------- on the screen ---------- */

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const tabs = (page: Page) => page.getByRole("navigation", { name: "Forms and screens" }).getByRole("link");
const label = (part: string, to: string) => ({ do: "set" as const, part, key: "label", to });

test("a tab leads to every form, every result screen and the look, and a dot says what is not published", async () => {
  const page = await begin(here, "match");
  assert.deepEqual(await tabs(page).allInnerTexts(), ["Match", "Pit", "Ranking", "Look", "Teams", "Event board", "Picklist", "Match planner", "Team page"]);
  assert.equal(await page.getByRole("link", { name: "Match", exact: true }).getAttribute("aria-current"), "page");
  assert.equal(await page.locator(".state b").innerText(), "Version 1 is live");
  assert.equal(await stateOn(page), "Nothing to publish");
  await pick(page, "Auto cycles");
  await button(page, "Copy").click();
  await tabs(page).nth(1).click(); // at once, before the change was sent
  await page.locator(".device .bumper", { hasText: "Pit" }).waitFor();
  const dot = page.getByRole("link", { name: "Match not published", exact: true });
  await dot.waitFor({ timeout: 10_000 }); // long before the next look at the server
  assert.equal(await page.title(), "Edit Pit, CIS Scouting");
  assert.equal(await stateOn(page), "Nothing to publish");
  await page.goBack();
  await saved(page);
  assert.equal((await itemsOn(page)).length, 4);
  const back = page.getByRole("link", { name: "Back to Setup" });
  assert.equal(await back.getAttribute("href"), "/setup#design-match", "Setup shows the line of this form");
  await back.click();
  await page.getByRole("heading", { name: "Setup" }).waitFor();
});

test("the frame stays where it is while the next form is on its way, and nobody reads about the server for a moment", async () => {
  const page = await begin(here, "match");
  await page.route("**/api/admin/designs/*", async route => {
    await new Promise(done => setTimeout(done, 300));
    await route.continue();
  });
  const seen = await page.evaluateHandle(() => {
    const seen = new Set<string>(), highOf = (place: string) => Math.round(document.querySelector(place)?.getBoundingClientRect().height ?? 0);
    let since = 0; // when the words came, for now unseen. On a slow computer half a second can be over, and then they are right
    const look = () => {
      const words = document.querySelector(".opening"), isSeen = words && Number(getComputedStyle(words).opacity) > 0;
      since = words ? since || performance.now() : 0;
      seen.add([".top", ".bar", ".both", ".panel"].map(highOf).join() + (isSeen && performance.now() - since < 400 ? words.textContent : ""));
      requestAnimationFrame(look);
    };
    look();
    return seen;
  });
  await tabs(page).nth(1).click();
  await page.locator(".device .bumper", { hasText: "Pit" }).waitFor();
  assert.deepEqual(await seen.evaluate(seen => [...seen]), ["50,67,603,603"]);
  await page.context().close();
});

/** The color of one point of the screen. */
async function colorAt(page: Page, x: number, y: number): Promise<string> {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString("base64");
  return page.evaluate(async png => {
    const bitmap = await createImageBitmap(await (await fetch("data:image/png;base64," + png)).blob()), pen = new OffscreenCanvas(1, 1).getContext("2d")!;
    pen.drawImage(bitmap, 0, 0);
    return pen.getImageData(0, 0, 1, 1).data.slice(0, 3).join();
  }, png);
}

test("a row of many tabs keeps its height, and a shade at its edge says that there are more", async () => {
  const usual = here.chrome, INK = "255,255,255";
  here.chrome = await chromium.launch({ channel: "chrome", headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] }); // as on a laptop with Windows
  try {
    const page = await here.admin(LAPTOP), heightOf = () => page.locator(".top").evaluate(row => row.getBoundingClientRect().height);
    await openEditor(page, "match");
    const height = await heightOf();
    await page.evaluate(async () => {
      for (const title of ["Drive team", "Human player", "Strategy", "Alliance selection", "Robot inspection"]) {
        const doc = { kind: "form", title, about: "team", pages: [{ id: "p_first", title, items: [] }] };
        await fetch("/api/admin/designs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc }) });
      }
    });
    await openEditor(page, "match");
    assert.deepEqual([await tabs(page).count(), await heightOf()], [14, height]);
    assert.deepEqual([await colorAt(page, 50, 4) === INK, await colorAt(page, 1278, 4) === INK], [true, false], "there is more on the right");
    await tabs(page).last().scrollIntoViewIfNeeded();
    assert.deepEqual([await colorAt(page, 50, 4) === INK, await colorAt(page, 1278, 4) === INK], [false, true], "and now on the left");
  } finally {
    await here.chrome.close();
    here.chrome = usual;
    await here.fresh();
  }
});

test("it says which version is live, and when no phone offers it", async () => {
  await publishNow(here, "ranking", (doc: FormDoc) => ({ ...doc, title: "Places" }));
  await putAway(here, "ranking");
  const page = await begin(here, "ranking");
  await page.locator(".state b", { hasText: "Version 2 is off the phones" }).waitFor();
});

test("nobody reads that it is live before that is known, and the first answer is enough for that and for the tabs", async () => {
  await putAway(here, "ranking");
  const page = await here.admin(LAPTOP), first = Promise.withResolvers<void>(), state = page.locator(".state");
  let asked = 0;
  await page.route("**/api/admin/status", async route => {
    if (++asked > 1) return; // no answer comes
    await first.promise;
    await route.continue();
  });
  await page.goto(here.url + "/edit/ranking");
  await state.getByText(/^Version \d$/).waitFor();
  await lookNow(page);
  await until(async () => asked === 2, "one more question to the server");
  first.resolve();
  await state.getByText(/^Version \d is off the phones$/).waitFor();
  assert.equal(await tabs(page).count(), 9);
});

test("a form that a phone has brought back after a backup is not called new", async () => {
  await here.db.query("update app.designs set live = null where slug = 'ranking'");
  const page = await begin(here, "ranking");
  assert.equal(await page.locator(".state b").innerText(), "Version 2 is not live");
  await here.fresh();
});

test("undo and redo lead to the page where something has changed, also with the keys that everybody knows", async () => {
  const page = await begin(here, "match");
  await turnTo(page, "Finish");
  await pick(page, "Comments");
  await button(page, "Move up").click();
  await turnTo(page, "Match");
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  await page.locator(".editor > [role=status]", { hasText: "Undone" }).waitFor({ state: "attached" });
  await turnTo(page, "Match");
  await page.keyboard.press("Control+Shift+Z");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Comments", "Defense rank"]);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  await page.keyboard.press("Control+y");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Comments", "Defense rank"]);
  assert.equal(await button(page, "Redo").getAttribute("aria-disabled"), "true");
  await turnTo(page, "Match");
  await page.keyboard.press("Control+y");
  assert.equal((await itemsOn(page))[0], "Auto cycles", "without anything to do it leads nowhere");
  await saved(page);
});

test("after Undo the panel does not go on about something that is gone", async () => {
  const page = await begin(here, "match");
  await pick(page, "Auto cycles");
  await button(page, "Copy").click();
  await button(page, "Undo").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.equal(await page.locator(".panel h2").first().innerText(), "Match");
  await saved(page, /Nothing to publish/);
});

test("while somebody tries the form, the keys for Undo leave the draft alone", async () => {
  const page = await begin(here, "match");
  await pick(page, "Auto cycles");
  await button(page, "Copy").click();
  await button(page, "Try it").click();
  await button(page, "Teleop cycles, add one").click();
  await page.keyboard.press("Control+z");
  await button(page, "Back to editing").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Auto cycles copy", "Teleop cycles", "Broke down?"]);
});

test("publish and history open their sheets, and publish only when there is something to publish", async () => {
  const page = await begin(here, "match"), sheet = page.locator("dialog[open]");
  await button(page, "Publish").click({ force: true });
  assert.equal(await sheet.count(), 0);
  await button(page, "History").click();
  await sheet.getByRole("heading", { name: /^History/ }).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await button(page, "Publish").click();
  await sheet.getByRole("heading", { name: /^Publish/ }).waitFor();
  await page.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
  assert.equal(await page.locator(".tools").count(), 1, "Escape has closed the sheet and nothing else");
});

/* ---------- signal, the server and other admins ---------- */

test("without signal the work goes on, and it is sent as soon as there is signal again", async () => {
  const page = await begin(here, "match");
  await page.context().setOffline(true);
  await saved(page, /^No signal. Nothing to publish.$/);
  await page.locator(".editor > [role=status]", { hasText: "No signal" }).waitFor({ state: "attached" }); // a screen reader says it too
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await button(page, "Copy").click();
  await saved(page, /^No signal. 2 changes are only on this device. They are sent by themselves.$/);
  assert.deepEqual(await draftOf(here, "match"), []);
  await page.context().setOffline(false);
  await saved(page);
  assert.deepEqual((await draftOf(here, "match")).map(one => one.do), ["move", "add"]);
});

test("when it cannot be opened without signal it says so, with what waits on this device", async () => {
  const page = await begin(here, "match");
  await page.context().setOffline(true);
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await saved(page, /1 change is only on this device/);
  await page.route("**/api/**", route => route.abort());
  await page.context().setOffline(false);
  await page.reload();
  await page.getByText("The editor needs a signal to open. No signal. 1 change is only on this device. It is sent by itself.").waitFor();
  await page.unroute("**/api/**");
  await saved(page);
  assert.deepEqual(await itemsOn(page), ["Teleop cycles", "Auto cycles", "Broke down?"]);
});

test("a change that the server refuses is taken back, and a form that is not there is named", async () => {
  const page = await begin(here, "match");
  await page.route("**/edits", route => route.fulfill({ status: 400, json: { error: "The server could not read this change." } }));
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  await saved(page, /^1 change could not be saved and was taken back. Nothing to publish.$/);
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  await page.unroute("**/edits");
  await page.goto(here.url + "/edit/nothing");
  await page.getByText(/There is no form, result screen or look with this name/).waitFor();
  await tabs(page).first().waitFor(); // they come with an answer of their own
  assert.equal(await tabs(page).count(), 9, "all others are still one tap away");
});

test("two admins work on one form at the same time, and each sees what the other one does", async () => {
  const sam = await begin(here, "match"), priya = await edit(here, "match", { ...LAPTOP, name: "Priya" });
  await pick(sam, "Auto cycles");
  await button(sam, "Move down").click();
  await pick(priya, "Broke down?");
  await button(priya, "Copy").click();
  await saved(sam, /Priya is working on it too/);
  await saved(priya, /Sam is working on it too/);
  const both = ["Teleop cycles", "Auto cycles", "Broke down?", "Broke down? copy"];
  assert.deepEqual([await itemsOn(sam), await itemsOn(priya)], [both, both]);
});

test("a new question of a form can be shown on a screen that was open when somebody published it", async () => {
  const page = await begin(here, "team"), id = "q_fouls";
  await publishNow(here, "match", (doc: FormDoc) => {
    doc.pages[1]!.items.push({ id, type: "counter", label: "Fouls", width: "half", set: {} });
    return doc;
  });
  await lookNow(page);
  await pick(page, "Driver rank");
  await page.locator(".panel select option", { hasText: "Fouls" }).waitFor({ state: "attached" });
  await page.locator(".panel select").selectOption({ label: "Fouls" });
  await saved(page);
  await page.waitForFunction(() => !document.querySelector(".panel")!.textContent!.includes("names a question that no form has"));
  await here.fresh();
});

test("who has worked on it an hour ago is not named", async () => {
  const page = await begin(here, "match", [label(AUTO_ID, "Fuel in auto")]);
  await here.db.query("update app.draft_edits set by = 'Priya', at = now() - interval '6 minutes'");
  await openEditor(page, "match");
  await saved(page);
  assert.equal(await stateOn(page), "1 change saved, not published");
  await here.db.query("update app.draft_edits set at = now() - interval '4 minutes'");
  await openEditor(page, "match");
  await page.getByText("1 change saved, not published. Priya is working on it too.").waitFor();
});

/* ---------- a narrow screen ---------- */

/** Only a real phone has a keyboard. This is what its browser says when it comes up. */
const openKeyboard = (page: Page, height: number, offsetTop = 0): Promise<void> => page.evaluate(now => {
  for (const [key, value] of Object.entries(now)) Object.defineProperty(visualViewport, key, { value, configurable: true });
  visualViewport!.dispatchEvent(new Event("resize"));
}, { height, offsetTop });

const highOf = (page: Page, place: string) => page.locator(place).first().evaluate(element => element.getBoundingClientRect().height);

test("on a phone the panel comes up from below, and the item it is about stays in sight above it", async () => {
  const page = await begin(here, "match", [], PHONE), panel = page.locator(".panel");
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.getByRole("group", { name: "Size" }).isVisible(), false);
  assert.ok(await highOf(page, ".buttons") <= 48, "all buttons in one row");
  assert.equal((await page.locator(".device").boundingBox())!.width, 390);

  await turnTo(page, "Finish");
  await itemOn(page, "Comments").tap();
  await panel.waitFor();
  assert.equal(await page.locator(".top").isVisible() || await page.locator(".bar").isVisible(), false, "the two lines on top make room");
  assert.ok(await highOf(page, ".panel") <= 422, "half of the screen at most");
  for (const place of ["#item-" + COMMENTS_ID, ".tools", ".plus"]) await inSight(page, place);
  assert.equal(await page.evaluate(() => document.activeElement!.matches("input, textarea")), false, "a tap opens no keyboard");
  await button(page, "Done").tap();
  assert.equal(await panel.isVisible(), false);
  assert.equal(await page.locator(".top").isVisible(), true);

  await button(page, "Form").tap();
  assert.equal(await panel.getByRole("heading").first().innerText(), "Match");
  await page.locator(".device .bumper").tap();
  assert.equal(await panel.isVisible(), false, "a tap beside everything closes it too");
  await itemOn(page, "Driver rank").tap();
  await page.keyboard.press("Escape");
  assert.deepEqual([await panel.isVisible(), await page.locator(".tools").count()], [false, 0], "and so does Escape");
});

test("on a phone going back closes the panel first, step by step, and leaves the editor only when it is closed", async () => {
  const page = await begin(here, "match", [], PHONE), panel = page.locator(".panel"), title = panel.getByRole("heading").first();
  const goBack = async () => {
    await page.goBack();
    return [new URL(page.url()).pathname, await panel.isVisible() && await title.innerText()];
  };
  await itemOn(page, "Teleop cycles").tap();
  assert.deepEqual(await goBack(), ["/edit/match", false]);
  await itemOn(page, "Auto cycles").tap();
  await button(page, "Change type").tap();
  await title.getByText("Change the type").waitFor();
  assert.deepEqual(await goBack(), ["/edit/match", "Counter"], "from a menu it leads to the question");
  assert.deepEqual(await goBack(), ["/edit/match", false]);
  await itemOn(page, "Broke down?").tap();
  await button(page, "Done").tap();
  assert.deepEqual(await goBack(), ["/setup", false], "a panel that was closed leaves nothing behind");
});

test("while the panel is open on a phone, it says when there is no signal and when a change was refused", async () => {
  const page = await begin(here, "match", [], PHONE), label = page.locator(".panel").getByLabel("Label", { exact: true });
  await itemOn(page, "Teleop cycles").tap();
  assert.equal(await page.locator(".bar").isVisible(), false, "as long as all is well there is nothing to say");
  await page.context().setOffline(true);
  await label.fill("Teleop fuel");
  await page.getByText("No signal. 1 change is only on this device. It is sent by itself.").first().waitFor();
  assert.equal(await page.locator(".bar .buttons").isVisible(), false);
  await inSight(page, ".state");
  await inSight(page, ".hit[aria-current]");
  await page.context().setOffline(false);
  await page.locator(".bar").waitFor({ state: "hidden" });
  await page.route("**/edits", route => route.fulfill({ status: 400, json: { error: "The server could not read this change." } }));
  await label.fill("Words that are refused");
  await page.getByText(/^1 change could not be saved and was taken back\./).first().waitFor();
  assert.equal(await label.inputValue(), "Teleop fuel");
});

test("the panel stands on the keyboard of a phone, and the item is still in sight", async () => {
  const page = await begin(here, "match", [], { ...PHONE, viewport: { width: 360, height: 640 } });
  await turnTo(page, "Finish");
  await itemOn(page, "Comments").tap();
  await fillPanel(page);
  await openKeyboard(page, 360, 40);
  const box = await page.locator(".editor").boundingBox(), panel = (await page.locator(".panel").boundingBox())!;
  assert.deepEqual(box, { x: 0, y: 40, width: 360, height: 360 });
  assert.deepEqual([panel.height, panel.y + panel.height], [180, 400], "half of what is left, and right above the keyboard");
  await inSight(page, ".hit[aria-current]");
  await page.evaluate(() => {
    for (const [key, value] of [["scale", 2], ["height", 200]]) Object.defineProperty(visualViewport, key!, { value, configurable: true });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  assert.deepEqual(await page.locator(".editor").boundingBox(), box, "whoever zooms in to read does not want everything to change");
});

test("on a phone that lies on its side, the name of the box in which somebody types stands above it", async () => {
  const page = await begin(here, "match", [], { ...PHONE, viewport: { width: 844, height: 390 } });
  await itemOn(page, "Auto cycles").tap();
  await page.locator(".panel").getByLabel("Help text").tap();
  await openKeyboard(page, 190);
  for (const name of ["Help text", "Highest value"]) {
    await inSight(page, ".setting:focus-within label");
    await inSight(page, ".panel :focus");
    assert.equal(await page.locator(".setting:focus-within label").innerText(), name);
    await page.keyboard.press("Tab");
  }
});

test("nothing on the canvas lies over the panel, and its title and the way out of it stay in sight", async () => {
  const page = await begin(here, "match", [], PHONE);
  await itemOn(page, "Teleop cycles").tap();
  await fillPanel(page);
  await page.locator(".canvas").evaluate(canvas => { canvas.scrollTop = 0; }); // the picked item is behind the panel now
  await inSight(page, ".panel");
  await page.locator(".panel .screen-body").evaluate(body => { body.scrollTop = 700; });
  await inSight(page, ".close");
  const [title, close, around] = await Promise.all([".panel h2", ".close", ".panel"].map(async place => (await page.locator(place).boundingBox())!));
  assert.ok(title!.y >= around!.y && title!.y < around!.y + 5, "the title stands at the upper end");
  assert.ok(close!.y > around!.y && close!.x + close!.width === around!.x + around!.width - 14, "and the way out where the boxes end");
  await itemOn(page, "Auto cycles").tap();
  assert.equal(await page.locator(".panel .screen-body").evaluate(body => body.scrollTop), 0, "the panel of another item begins at its top");
  await button(page, "Done").tap();
  assert.equal(await page.locator(".panel").isVisible(), false);
});

test("on a phone More leads to Try it and to the history, and the open tab is in sight", async () => {
  const page = await begin(here, "team", [], PHONE), more = page.locator("dialog[open]");
  await inSight(page, ".top [aria-current]");
  await button(page, "Screen").waitFor();
  await button(page, "More").tap();
  await more.waitFor();
  assert.deepEqual(await more.getByRole("button").allInnerTexts(), ["History"], "only a form can be tried");
  await openEditor(page, "match");
  await button(page, "More").tap();
  await more.getByRole("button", { name: "Try it" }).click();
  await page.getByText("Practice only, nothing is saved").waitFor();
  await more.waitFor({ state: "detached" });
  const { y, height } = (await page.locator(".device .savebar").boundingBox())!;
  assert.ok(Math.abs(y + height - 844) < 1, "the button at the bottom is where it is on a real phone");
  assert.ok(await highOf(page, ".cell") > 100);
});

/* ---------- to see, to hit and to hear ---------- */

test("whoever makes the page four times as large can scroll the lines on top away and sees a whole question", async () => {
  const page = await begin(here, "match", [], { viewport: { width: 320, height: 180 } }); // what is left of 1280 by 720 px
  const { x, y } = (await page.locator(".device").boundingBox())!;
  await page.mouse.move(x + 100, y + 10);
  await page.mouse.wheel(0, 260);
  await page.waitForFunction(() => document.querySelector(".top")!.getBoundingClientRect().bottom < 0);
  const { top, bottom } = await itemOn(page, "Auto cycles").evaluate(item => item.getBoundingClientRect());
  assert.ok(Math.min(bottom, 180) - Math.max(top, 0) > 150, top + " to " + bottom);
  await pick(page, "Auto cycles");
  await button(page, "Move down").click();
  assert.deepEqual(await itemsOn(page), ["Teleop cycles", "Auto cycles", "Broke down?"]);
});

test("a long title takes as many lines as it needs, also with large letters, and everything else begins below it", async () => {
  const page = await begin(here, "match", [{ do: "set", part: "", key: "title", to: "Everything one robot does in one match" }]);
  for (const [width, letters] of [[1280, "100%"], [1280, "200%"], [360, "200%"]] as const) {
    await resize(page, width, 720, letters);
    if (width === 360) await button(page, "Form").click();
    const [box, words, next] = await page.locator(".panel h2").evaluate((title: HTMLElement) =>
      [title.offsetHeight, title.scrollHeight, title.nextElementSibling!.getBoundingClientRect().top - title.getBoundingClientRect().bottom]);
    assert.ok(words! <= box! && next! >= 0, [width, letters, box, words, next].join());
  }
});

test("with large letters the buttons of a phone take two rows, and no word on them is broken", async () => {
  for (const slug of ["teams", "match"]) {
    const page = await begin(here, slug, [], { ...PHONE, viewport: { width: 360, height: 740 } });
    for (const letters of ["100%", "130%", "150%", "200%"]) {
      await resize(page, 360, 740, letters);
      assert.deepEqual([...await brokenIn(page, ".bar"), ...await faultsIn(page, ".bar")], [], slug + " " + letters);
    }
  }
});

test("in a contrast theme the dot of a form with changes can still be seen", async () => {
  await begin(here, "match", [label(AUTO_ID, "Fuel in auto")]);
  const page = await edit(here, "pit", { ...LAPTOP, forcedColors: "active", colorScheme: "dark" });
  const dot = await page.getByRole("link", { name: "Match not published" }).locator("i").evaluate(dot => getComputedStyle(dot).backgroundColor);
  assert.equal(dot, "rgb(11, 92, 173)");
});

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " everything is big enough, readable and inside the screen, from 360 to 1280 px", async () => {
    await publishNow(here, "look", () => look);
    const page = await begin(here, "match"), sizes = [
      [360, 640], [390, 844], [899, 700], [900, 700], [1280, 720], [360, 640, "200%"], [390, 844, "150%"], [1280, 720, "200%"],
    ] as const;
    const check = async (state: string) => {
      for (const [width, height, letters] of sizes) {
        await resize(page, width, height, letters);
        assert.deepEqual(await faultsOn(page), [], [name, state, width, letters].join(", "));
      }
      await resize(page, 1280, 720);
    };
    await check("a form as it opens");
    await pick(page, "Auto cycles");
    await button(page, "Move down").click();
    await check("an item is picked");
    await button(page, "Try it").click();
    await check("Try it");
    for (const slug of ["team", "board", "look"]) {
      await openEditor(page, slug);
      await check(slug);
    }
    });

test("a screen reader finds the title, the tabs, the items and the tools by their names", async () => {
  const page = await begin(here, "match", [label(AUTO_ID, "Fuel in auto"), label(TELEOP_ID, "Fuel later")]);
  await pick(page, "Fuel in auto");
  const spoken = (await spokenOn(page)).map(({ role, name }) => role + " " + name);
  for (const one of [
    "heading Edit Match", "navigation Forms and screens", "link Back to Setup", "link Match not published", "link Pit",
    "button Undo", "button Redo", "group Size", "button Phone", "button Try it", "button Publish", "navigation Pages of this form",
    "button Edit Fuel in auto, Counter", "group Tools for Fuel in auto", "button Move down", "button Copy", "button Remove",
    "button Add below Fuel in auto", "button Edit Fuel later, Counter", "button Add a question", "complementary Settings",
  ]) assert.ok(spoken.includes(one), one + " is not in " + spoken.join(" | "));
  assert.equal(spoken.filter(one => one.includes("add one")).length, 0, "nothing below the handles is read out");
  const twice = (await spokenOn(page)).filter(({ name, description }) => description && name.includes(description)).map(({ name }) => name);
  assert.deepEqual(twice, ["Add below Fuel in auto"], "no word is said twice, but this one says below what");
});
