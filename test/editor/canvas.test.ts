// The canvas of the editor: what stands on it, picking an item, its tools, and trying the form.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import type { Edit } from "../../src/shared/draft.ts";
import type { Doc, FormDoc, Item } from "../../src/shared/types.ts";
import { middleOf } from "../help/hands.ts";
import { looks } from "../help/samples.ts";
import { begin, change, draftOf, edit, inSight, itemOn, itemsOn, LAPTOP, openEditor, PHONE, pick, saved, turnTo } from "../help/screens/canvas.ts";
import { publishNow, putAway, withEvent } from "../help/screens/event.ts";
import { AUTO, BROKE_ID, countsOn, DRIVER_ID, openForm, pictures, press, TELEOP, TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const MATCH_PAGE = "p_965c2df93dd6", FINISH_PAGE = "p_1132357aff3e"; // of src/server/start/match.json

/** A new form or result screen that was never published. */
async function beginNew(doc: Doc): Promise<Page> {
  const page = await begin(here, "match");
  const { slug } = await page.evaluate(doc => fetch("/api/admin/designs", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc }),
  }).then(answer => answer.json()), doc);
  await openEditor(page, slug);
  return page;
}
const text = async (page: Page, place: string) => (await page.locator(place).first().innerText()).replace(/\s+/g, " ").trim();
const widthOf = async (page: Page, place: string) => (await page.locator(place).first().boundingBox())!.width;
const counts = (page: Page) => page.locator(".big-key-value").allInnerTexts();

/* ---------- what stands there ---------- */

test("a form looks as on a phone: a robot of the event, the pages, what it begins with, and the button at the bottom", async () => {
  const page = await begin(here, "match");
  assert.equal(await text(page, ".device .bumper"), "Team 9976 North Star Q1 Red 2");
  assert.deepEqual(await page.locator(".device .tabs button").allInnerTexts(), ["Match", "Finish"]);
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.deepEqual(await counts(page), ["0", "0", "No"]);
  assert.equal(await text(page, ".device .main"), "Next: Finish");
  assert.equal(await widthOf(page, ".device"), 390);
  const high = (await page.locator(".cell").first().boundingBox())!.height;
  assert.ok(high > 160, "big buttons are as high as on a real phone, although the window is low: " + high);

  await turnTo(page, "Finish");
  assert.match(await text(page, ".middle"), /^The app adds this\. It repeats the big buttons\. Check the counts Auto cycles/);
  assert.equal(await text(page, ".device .main"), "Save report");
});

test("what a report is about decides what stands on the bumper, and a tablet is as wide as there is room", async () => {
  const page = await begin(here, "pit");
  assert.equal(await text(page, ".device .bumper"), "Team 9976 North Star Pit", "in the pits there is no match");
  await page.locator(".canvas").evaluate(canvas => { canvas.scrollTop = 200; });
  await page.locator(".device .tabs button").nth(1).evaluate(button => { (button as HTMLElement).click(); }); // it is out of sight
  assert.equal(await page.locator(".canvas").evaluate(canvas => canvas.scrollTop), 0, "another page begins at its top");
  await button(page, "Tablet").click();
  assert.equal(await widthOf(page, ".device"), 820);
  await page.getByRole("link", { name: "Ranking", exact: true }).click();
  await page.locator(".bumper", { hasText: "Ranking" }).waitFor();
  assert.equal(await text(page, ".device .bumper"), "Ranking Q1", "a report about a whole match has no robot");
  assert.ok(await page.locator(".plate", { hasText: "9976" }).isVisible(), "the teams of that match");
  await page.setViewportSize({ width: 1000, height: 720 });
  assert.equal(await widthOf(page, ".device"), 1000 - 320 - 28, "all but the panel and the edges");
});

test("what has no words yet says what it is, in a pale color", async () => {
  const fresh = (id: string, type: string): Item => ({ id, type, label: "", width: "full", set: {} });
  const page = await begin(here, "match", [
    { do: "add", value: fresh("q_new_counter", "counter"), home: MATCH_PAGE, after: null },
    { do: "add", value: { ...fresh("q_new_choice", "choice"), options: [] }, home: FINISH_PAGE, after: null },
    { do: "add", value: { id: "p_new_page", title: "", items: [] }, home: "", after: FINISH_PAGE },
  ]);
  const colorOf = (words: string) =>
    page.locator(".device .below").getByText(words, { exact: true }).evaluate(element => getComputedStyle(element).color);
  assert.deepEqual(await itemsOn(page), ["New counter", "Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.notEqual(await colorOf("New counter"), await colorOf("Auto cycles"));
  await pick(page, "New counter");
  await button(page, "Copy").click();
  assert.ok(await page.evaluate(() => !document.activeElement!.matches("body, .panel")), "its first box waits for the words");
  await turnTo(page, "Finish");
  assert.deepEqual(await itemsOn(page), ["New choice", "Driver rank", "Defense rank", "Comments"]);
  await turnTo(page, "New page");
  assert.match(await text(page, ".middle"), /No questions yet\. Add the first one\. Add a question$/);
});

test("something new begins empty, and says so", async () => {
  const title = "Driver team", form = await beginNew({ kind: "form", title, about: "team", pages: [{ id: "p_first", title, items: [] }] });
  assert.equal(await text(form, ".state"), "Never published Saved, not published");
  assert.equal(await form.locator(".device .tabs").count(), 0, "one page needs no names");
  assert.equal(await text(form, ".middle"), "No questions yet. Add the first one. Add a question");
  const screen = await beginNew({ kind: "page", title: "Pick list", about: "event", items: [] });
  assert.equal(await text(screen, ".device"), "CIS Scouting Pick list No tiles yet. Add a tile");
});

/* ---------- picking, and the tools of the picked one ---------- */

test("a tap picks an item, and its tools move it, copy it and take it off", async () => {
  const page = await begin(here, "match"), picked = page.locator(".hit[aria-current=true]");
  assert.equal(await page.locator(".tools, .plus").count(), 0);
  await pick(page, "Teleop cycles");
  assert.deepEqual([await picked.count(), await page.locator(".tools").count()], [1, 1]);
  await button(page, "Move up").click();
  assert.deepEqual(await itemsOn(page), ["Teleop cycles", "Auto cycles", "Broke down?"]);
  await button(page, "Move up").click({ force: true }); // it is pale, and does nothing
  await button(page, "Move down").click();
  await button(page, "Move down").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Broke down?", "Teleop cycles"]);
  await button(page, "Copy").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Broke down?", "Teleop cycles", "Teleop cycles copy"]);
  assert.equal(await picked.getAttribute("aria-label"), "Edit Teleop cycles copy, Counter");
  await button(page, "Remove").click();
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Broke down?", "Teleop cycles"]);
  assert.equal(await picked.count(), 0, "a second press takes off nothing");
  await saved(page);
  assert.deepEqual((await draftOf(here, "match")).map(one => one.do), ["move", "move", "move", "add", "remove"]);
});

test("a tap beside everything lets go of the picked item, and so does Escape", async () => {
  const page = await begin(here, "match"), tools = page.locator(".tools");
  await pick(page, "Auto cycles");
  await page.locator(".canvas").click({ position: { x: 20, y: 200 } });
  assert.equal(await tools.count(), 0);
  await pick(page, "Auto cycles");
  await page.keyboard.press("Escape");
  assert.equal(await tools.count(), 0);
});

test("the plus opens the menu for a place below the item, and the dashed button for the end of the page", async () => {
  const page = await begin(here, "match"), tools = page.locator(".tools");
  const menu = page.locator(".panel").getByRole("heading", { name: /^Add/ });
  await pick(page, "Auto cycles");
  await button(page, "Add below Auto cycles").click();
  await menu.waitFor();
  assert.equal(await tools.count(), 1, "it is still to be seen below what");
  await button(page, "Close").click();
  assert.deepEqual([await menu.count(), await tools.count()], [0, 1], "one step back leads to the item");
  await button(page, "Add a question").click();
  await menu.waitFor();
  assert.equal(await tools.count(), 0);
});

test("the words of a heading or a note can be read while it is picked, and a finger can hit it", async () => {
  for (const options of [LAPTOP, PHONE]) {
    const page = await begin(here, "ranking", [], options), hit = itemOn(page, "It is OK to give robots the same place.");
    assert.ok((await hit.boundingBox())!.height >= 44);
    await hit.click();
    const [words, tools, plus] = await page.evaluate(() => {
      const range = document.createRange();
      range.selectNodeContents(document.querySelector(".device .note")!);
      const all = [range, document.querySelector(".tools")!, document.querySelector(".plus")!];
      return all.map(one => { const { top, bottom } = one.getBoundingClientRect(); return { top, bottom }; });
    });
    assert.ok(tools!.bottom <= words!.top && plus!.top >= words!.bottom, JSON.stringify([tools, words, plus]));
  }
});

test("the button at the bottom leads to the next page as on a phone, and the keyboard goes along", async () => {
  const page = await begin(here, "match");
  await button(page, "Next: Finish").focus();
  await page.keyboard.press("Enter");
  assert.deepEqual(await itemsOn(page), ["Driver rank", "Defense rank", "Comments"]);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "Finish", "it stands on the name of the page");
  assert.ok(await page.locator(".device .main").evaluate((save: HTMLElement) => save.inert), "Save report is only a picture");
});

test("a page with eight big buttons takes no more", async () => {
  const more = [1, 2, 3, 4, 5].map((n): Edit => {
    const value: Item = { id: "q_more_" + n, type: "counter", label: "Count " + n, width: "half", set: {} };
    return { do: "add", value, home: MATCH_PAGE, after: BROKE_ID };
  });
  const page = await begin(here, "match", more), items = page.locator(".cell");
  assert.equal(await items.count(), 8);
  assert.equal(await text(page, ".add"), "8 big buttons are the most that fit");
  await page.locator(".add").click({ force: true });
  assert.equal(await page.locator(".panel").getByRole("heading", { name: /^Add/ }).count(), 0);
  await pick(page, "Auto cycles");
  assert.equal(await page.locator(".plus").count(), 0);
  await button(page, "Copy").click({ force: true });
  assert.equal(await items.count(), 8);
});

test("the tools stay inside the canvas, also for a narrow item at its edge", async () => {
  const page = await begin(here, "team");
  for (const name of ["Teleop cycles", "Auto cycles", "Photos"]) {
    await itemOn(page, name).first().click();
    const [tools, around] = [(await page.locator(".tools").boundingBox())!, (await page.locator(".device").boundingBox())!];
    assert.ok(tools.x >= around.x && tools.x + tools.width <= around.x + around.width, name);
  }
});

test("the tools stay inside when the phone is turned, and when somebody looks at a tablet as at a phone", async () => {
  const phone = await begin(here, "team", [], { ...PHONE, viewport: { width: 844, height: 390 } }), laptop = await edit(here, "team");
  const isInside = async (page: Page) => {
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const [tools, around] = [(await page.locator(".tools").boundingBox())!, (await page.locator(".device").boundingBox())!];
    return tools.x >= around.x && tools.x + tools.width <= around.x + around.width;
  };
  await button(laptop, "Tablet").click();
  for (const page of [phone, laptop]) await itemOn(page, "Teleop cycles").first().click();
  await phone.setViewportSize(PHONE.viewport);
  await button(laptop, "Phone").click();
  assert.deepEqual([await isInside(phone), await isInside(laptop)], [true, true]);
});

test("after a tap in the middle of an item that is higher than the screen, its tools are in sight all the same", async () => {
  const options = Array.from({ length: 26 }, (_, n) => ({ id: "o_option_" + n, label: "Option " + (n + 1) + ", with so many words that it fills a row" }));
  const long: Item = { id: "q_long_test", type: "choice", label: "Which one?", width: "full", set: {}, options };
  for (const size of [LAPTOP, PHONE, { ...PHONE, viewport: { width: 360, height: 740 } }]) {
    const page = await begin(here, "match", [{ do: "add", value: long, home: FINISH_PAGE, after: DRIVER_ID }], size);
    await turnTo(page, "Finish");
    await itemOn(page, "Which one?").evaluate(item => item.scrollIntoView({ block: "center" }));
    const { x, y, height, width } = (await itemOn(page, "Which one?").boundingBox())!;
    assert.ok(height > size.viewport.height, "it is higher than the screen");
    await page.mouse.click(x + width / 2, y + height / 2);
    await inSight(page, ".tools");
  }
});

/* ---------- with the keyboard ---------- */

test("everything works with the keyboard, and it never loses its place", async () => {
  const page = await begin(here, "match"), place = page.locator(":focus");
  const press = async (...keys: string[]) => { for (const key of keys) await page.keyboard.press(key); };
  const nameOf = () => place.evaluate((element: HTMLElement) => (element.getAttribute("aria-label") ?? element.title) || element.className);
  const standsOn = async (name: string, why?: string) => assert.equal(await nameOf(), name, why);
  const isInPanel = async (why: string) => assert.ok(await place.evaluate(element => !!element.closest(".panel")), why);

  await itemOn(page, "Auto cycles").focus();
  await press("Tab");
  await standsOn("Edit Teleop cycles, Counter", "every item is one stop");
  await press("Enter");
  await isInPanel("Enter leads into the panel");
  await press("Escape");
  await standsOn("Edit Teleop cycles, Counter", "Escape leads back to the item, and it is still picked");
  await press("Tab");
  await standsOn("Move up", "the handle is no stop, because up and down do the same");
  await press("Enter");
  assert.deepEqual(await itemsOn(page), ["Teleop cycles", "Auto cycles", "Broke down?"]);
  await standsOn("Move up", "it is there for the next step");
  await page.getByText("Teleop cycles is now 1 of 3").waitFor({ state: "attached" });
  await press("Tab", "Enter", "Enter");
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Broke down?", "Teleop cycles"]);
  await standsOn("Move down");

  await press("Tab", "Enter");
  assert.equal((await itemsOn(page)).at(-1), "Teleop cycles copy");
  await isInPanel("after Copy the panel of the copy is there");
  await press("Escape", "Tab", "Tab", "Tab", "Tab");
  await standsOn("Remove");
  await press("Enter");
  assert.deepEqual(await itemsOn(page), ["Auto cycles", "Broke down?", "Teleop cycles"]);
  await standsOn("Edit Teleop cycles, Counter", "the one beside it");
  await press("Tab", "Enter");
  await isInPanel("after the last item comes the button for a new one");
  await press("Escape");
  await standsOn("add");
});

/* ---------- result screens ---------- */

test("a screen about one team shows the team with the most reports, and any other one on demand", async () => {
  // Every team has two reports in the demo event. One of them gets a third.
  await here.db.query(`update app.reports set team = '9985' where id = (
    select id from app.reports where match not in (select match from app.reports where team = '9985') order by match limit 1)`);
  const page = await begin(here, "team"), chooser = page.locator(".sample select");
  assert.equal(await page.getByText("Made-up numbers").count(), 0, "there are reports");
  assert.equal(await chooser.inputValue(), "9985");
  assert.equal(await text(page, ".device .bumper"), "Team 9985 Granite Gears");
  await chooser.selectOption("9974");
  assert.equal(await text(page, ".device .bumper"), "Team 9974 Prairie Bots");
  await openEditor(page, "board");
  assert.equal(await page.locator(".sample").count(), 0, "a screen about all teams has nothing to choose");
});

test("a screen about all teams has the same head as in the app", async () => {
  /** Its picture, its words without the chip, and its ground. */
  const headOn = (page: Page, place: string) => page.locator(place).evaluate(head => {
    let at = head;
    while (getComputedStyle(at).backgroundColor === "rgba(0, 0, 0, 0)") at = at.parentElement!;
    const words = [...head.querySelectorAll("small, h1, b")].map(one => one.lastChild!.textContent!.trim());
    return [head.querySelectorAll("img").length, ...words.sort(), getComputedStyle(at).backgroundColor];
  });
  const page = await begin(here, "board"), drawn = await headOn(page, ".device .head");
  assert.deepEqual(drawn, [1, "CIS Scouting", "Event board", "rgb(239, 226, 205)"]);
  await page.goto(here.url + "/results/board");
  await page.getByRole("heading", { name: "Event board" }).waitFor();
  assert.deepEqual(await headOn(page, ".rests > header"), drawn);
});

test("a table on a tile can be moved sideways although the handles lie over it, and it shows no scroll bar that nobody could pull", async () => {
  const page = await begin(here, "teams"), table = page.locator(".device .sideways").first();
  assert.equal(await table.evaluate(element => getComputedStyle(element).scrollbarWidth), "none");
  const { x, y } = await middleOf(itemOn(page, "All teams"));
  await page.mouse.move(x, y);
  await page.mouse.wheel(90, 0);
  await page.waitForFunction(() => document.querySelector(".device .sideways")!.scrollLeft === 90);
  assert.deepEqual(await draftOf(here, "teams"), []);
});

test("without any reports it shows made-up numbers, and says so", async () => {
  await withEvent(here, {}, async () => {
    const page = await begin(here, "team");
    await page.getByText("Made-up numbers, because there are no reports yet.").waitFor();
    assert.match(await text(page, ".device .bumper"), /^Team 99\d\d \D+$/);
    assert.match(await text(page, ".device .facts"), /^Watched in \d matches\.$/, "as on the screen itself");
  });
});

test("the longest name of a team does not make the choice of teams wider than a phone", async () => {
  const teams = [{ number: "9974", name: "The Bolt Brigade of the Upper Mississippi River Valley" }];
  await withEvent(here, { teams }, async () => {
    const page = await begin(here, "team", [], { viewport: { width: 390, height: 844 } }), box = (await page.locator(".sample select").boundingBox())!;
    assert.ok(box.x + box.width <= 390, "it ends at " + (box.x + box.width) + " px");
  });
});

test("a tile whose question nobody asks any more says so and can still be picked", async () => {
  await publishNow(here, "match", (doc: FormDoc) => {
    for (const page of doc.pages) page.items = page.items.filter(({ id }) => id !== TELEOP_ID && id !== DRIVER_ID);
    return doc;
  });
  const page = await begin(here, "team");
  assert.equal(await page.getByText("No longer asked. Pick another question.").count(), 3, "two of Teleop cycles and one of Driver rank");
  assert.deepEqual((await itemsOn(page)).slice(0, 4), ["Teleop cycles", "Auto cycles", "Teleop cycles by match", "Driver rank"]);
  assert.equal(await itemOn(page, "Driver rank").getAttribute("aria-label"), "Edit Driver rank, Big number");
  await pick(page, "Driver rank");
  await button(page, "Move up").click();
  await saved(page);
  assert.deepEqual((await itemsOn(page)).slice(0, 4), ["Teleop cycles", "Auto cycles", "Driver rank", "Teleop cycles by match"]);
  await here.fresh();
});

test("a tile about a form that is off the phones says so, and never that nobody has picked a question", async () => {
  await putAway(here, "match");
  const page = await begin(here, "team");
  assert.equal(await page.getByText("Match is off the phones. Pick another question.").count(), 5);
  assert.equal(await page.getByText("Pick a question.").count(), 0);
  await here.fresh();
});

/* ---------- the look ---------- */

test("on the tab of the look the first page of the match form wears the draft, and all around it stays as it is", async () => {
  const page = await begin(here, "look"), set = (key: string, to: string): Edit => ({ do: "set", part: "", key, to });
  const groundOf = (place: string) => page.locator(place).evaluate(element => getComputedStyle(element).backgroundColor);
  assert.deepEqual([await groundOf(".device"), await groundOf(".editor")], ["rgb(239, 226, 205)", "rgb(255, 255, 255)"]);
  const { ground, panel, ink } = looks.hex, colors = [set("ground", ground), set("panel", panel), set("ink", ink)];
  await change(here, "look", [...colors, set("app", "Hawk Eye"), set("logo", ""), set("size", "large")], "Priya");
  await page.locator(".head", { hasText: "Hawk Eye" }).waitFor();
  assert.deepEqual([await groundOf(".device"), await groundOf(".editor")], ["rgb(23, 23, 23)", "rgb(255, 255, 255)"]);
  assert.equal(await page.locator(".head img").count(), 0, "without a logo there is the plain mark");
  assert.equal(await page.locator(".device").evaluate(device => parseFloat(getComputedStyle(device).fontSize)), 16 * 1.12);
  assert.deepEqual(await page.locator(".device .big-key-label").allInnerTexts(), ["Auto cycles", "Teleop cycles", "Broke down?"]);
  assert.equal(await page.locator(".hit, .add").count(), 0, "nothing on it can be picked");
  await turnTo(page, "Finish");
  await page.locator(".device .label", { hasText: "Driver rank" }).waitFor();
});

/* ---------- try it ---------- */

test("Try it follows the rules of the form screen, page after page, and leaves nothing behind", async () => {
  const page = await begin(here, "match", [{ do: "remove", part: FINISH_PAGE }]), tap = (name: string) => button(page, name).click();
  await tap("Try it");
  assert.equal(await text(page, ".state"), "Practice only, nothing is saved");
  assert.equal(await page.locator(".hit, .add, .panel").count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "Back to editing", "a place for the keyboard");
  await inSight(page, ".device .savebar");
  for (const name of [TELEOP, TELEOP, AUTO]) await tap(name);
  assert.deepEqual(await counts(page), ["1", "2", "No"]);
  assert.equal(await text(page, ".undo"), "Undo Auto cycles 1");
  await page.locator(".undo").click();
  assert.deepEqual(await counts(page), ["0", "2", "No"]);
  await tap("Next: Check"); // big buttons are always followed by a look at the counts
  assert.match(await text(page, ".device .check"), /^Check the counts Auto cycles Not tapped Teleop cycles Broke down\? Not tapped/);
  assert.equal(await page.getByRole("textbox", { name: "Teleop cycles" }).inputValue(), "2");
  assert.equal(await text(page, ".device .main"), "Practice only, nothing is saved");
  await tap("Back to editing");
  await tap("Try it");
  assert.deepEqual(await counts(page), ["0", "0", "No"], "every try begins anew, on a page of the form");
  assert.equal((await draftOf(here, "match")).length, 1);
});

test("Try it says the same about the counts as the form of a scout", async () => {
  await publishNow(here, "match", (doc: FormDoc) => {
    doc.pages[0]!.items[0]!.set = { untapped: "No answer" };
    return doc;
  });
  const page = await begin(here, "match");
  await button(page, "Try it").click();
  await button(page, "Next: Finish").click();
  const tried = await countsOn(page), { page: phone, end } = await openForm(here);
  await press(phone, "Next: Finish");
  assert.equal(tried, await countsOn(phone));
  assert.match(tried, /^Auto cycles, Teleop cycles Not tapped 0, Broke down\? Not tapped/);
  await end();
  await here.fresh();
});

test("Try it takes answers of every kind, also a photo", async () => {
  const page = await begin(here, "pit"), pages = page.locator(".device .tabs button"), photo = page.locator(".device figure img");
  await button(page, "Try it").click();
  await page.locator(".middle").evaluate(middle => { middle.scrollTop = 300; });
  await button(page, "Next: Scoring").click();
  assert.equal(await page.locator(".middle").evaluate(middle => middle.scrollTop), 0, "the next page begins at its top");
  await pages.last().click();
  await page.locator(".device input[type=file]:not([capture])").first().setInputFiles((await pictures(page, 1, 400, 300))[0]!);
  await photo.waitFor();
  await pages.first().click();
  await pages.last().click();
  await photo.waitFor(); // it is still there after another page
  const stored = await page.evaluate(() => new Promise<number>(done => {
    const asked = indexedDB.open("scouting");
    asked.onsuccess = () => {
      const all = asked.result.transaction("photos").objectStore("photos").count();
      all.onsuccess = () => { asked.result.close(); done(all.result); };
    };
  }));
  assert.equal(stored, 0, "nothing of it lies on this device");
});
