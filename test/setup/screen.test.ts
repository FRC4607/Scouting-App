// Sizes, colors, the keyboard and what a screen reader gets, with everything open that can be open. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { newForm } from "../../src/app/editor/parts.ts";
import { addEdits, makeDesign } from "../../src/server/db/drafts.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { newId } from "../../src/shared/text.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { openEditor } from "../help/screens/draft.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { phoneOf } from "../help/screens/reports.ts";
import { TELEOP_ID } from "../help/screens/scout.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const here = setup({ begin });

/** The demo event, and something wrong in every part. */
async function begin(): Promise<void> {
  await here.fresh();
  const mia = await here.scout("Mia", 2), at = new Date().toISOString();
  await here.scout("Maximiliana-Alexandra of Bolt Brigade", 1);
  await mia("PUT", "/api/reports/" + crypto.randomUUID(), { report: null, hash: "", clock: "" });
  await (await phoneOf(here, "Noa")).save({}, { event: "practice" });
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, pages: doc.pages.map(page => ({ ...page, items: page.items.filter(({ id }) => id !== TELEOP_ID) })) }));
  await publishNow(here, "ranking", doc => ({ ...doc, title: "Ranking of both alliances" }));
  await makeDesign(here.db, { doc: newForm("Climbs that nobody has published yet", "robot") }, "Sam");
  await addEdits(here.db, "match", { edits: [{ id: newId("e"), do: "set", part: "", key: "title", to: "Matches" }] }, "Priya");
  await putAway(here, "pit");
  const problem = "The second machine cannot be reached. Phones keep their copies until it has everything.";
  await saveSetting(here.db, "backup", { at, copiedAt: null, triedAt: at, place: null, problem });
}
after(() => assert.deepEqual(here.problems, []));

/** Opens every question, every form and every list. Nothing is changed on the server but one more link. */
async function openEverything(page: Page): Promise<void> {
  await button(page, "Use this event Practice").click();
  await button(page, "Change by hand").click();
  const schedule = page.getByRole("textbox", { name: "Schedule", exact: true });
  await schedule.fill((await schedule.inputValue()) + "\nQ90 9971 9972\nQ91 9971 9972 9973 9974 9975 1234");
  await button(page, "Save").click();
  await button(page, "Throw away").click();
  await button(page, "Make a new code").click();
  await page.getByLabel("Red 1").fill("Mia");
  await button(page, "Remove Mia").click();
  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await button(page, "Make a link").click();
  await button(page, "Throw away Climbs that nobody has published yet").click();
  await button(page, "Take off the phones Ranking of both alliances").click();
  await button(page, "Add it").click();
  await page.getByText("Say first what one report is about.").waitFor();
  await button(page, "Make new links").click();
  await sayYes(page, "Make new links");
  await page.locator("#tables .copy").first().waitFor();
  await button(page, "Switch all links off").click();
  await page.getByText("How to connect").click();
}

/** Addresses are there to be copied and not to be read, so they may be broken anywhere. */
const faults = async (page: Page) => (await faultsOn(page)).filter(({ what, where }) => !(what.startsWith("is broken") && where.startsWith("p.text")));

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " everything is big enough, readable and inside the screen, from 320 to 1280 px and with large text", async () => {
    await publishNow(here, "look", () => look);
    const page = await here.admin();
    for (const isOpen of [false, true]) {
      if (isOpen) await openEverything(page);
      for (const [width, height] of [[320, 568], [360, 640], [390, 844], [768, 1024], [1280, 800]] as const)
        for (const text of ["100%", "150%", "200%"]) {
          await resize(page, width, height, text);
          assert.deepEqual(await faults(page), [], [name, width, text, isOpen ? "all open" : "as it opens"].join(" "));
        }
    }
    await page.context().close();
  });

/* ---------- edges and frames ---------- */

const pale = async (page: Page) => (await faultsOn(page)).filter(({ what }) => what.startsWith("keyboard frame"));

test("the frame of the keyboard can be seen on a button that is off, in every look", async () => {
  for (const [name, look] of Object.entries(looks)) {
    await publishNow(here, "look", () => look);
    const page = await here.admin();
    await page.keyboard.press("Tab");
    for (const kind of ["key", "main"]) {
      await button(page, "Make a new code").evaluate((button, kind) => {
        Object.assign(button, { className: kind, ariaDisabled: "true" });
        (button as HTMLElement).focus();
      }, kind);
      assert.ok(await page.evaluate(() => document.activeElement!.matches(":focus-visible")));
      assert.deepEqual(await pale(page), [], name + ", " + kind);
    }
    await openEditor(page, here.url);
    await page.locator(".hit").first().click();
    await page.keyboard.press("Tab");
    await button(page, "Move up").focus(); // it is at the top already
    assert.equal(await button(page, "Move up").getAttribute("aria-disabled"), "true");
    assert.deepEqual(await pale(page), [], name + ", the tools of a question");
    await page.context().close();
  }
});

test("a question has an edge that can be seen, also when the buttons have the color of the cards", async () => {
  await publishNow(here, "look", () => ({ ...looks.dunes, accent: looks.dunes.panel }));
  const page = await here.admin();
  await button(page, "Make a new code").click();
  const [edge, card] = await page.locator(".confirm").evaluate(box => [getComputedStyle(box).borderTop, getComputedStyle(box.closest(".card")!).backgroundColor]);
  assert.deepEqual([edge, card], ["2px solid rgb(0, 0, 0)", "rgb(255, 255, 255)"]);
  await page.context().close();
});

test("in a contrast theme a sheet has an edge, and a picked color is still that color", async () => {
  await publishNow(here, "look", () => looks.dunes);
  const page = await here.admin({ viewport: { width: 1280, height: 800 }, forcedColors: "active" });
  await openEditor(page, here.url, "look");
  assert.equal(await page.locator(".colors [aria-pressed=true]").evaluate(color => getComputedStyle(color).backgroundColor), "rgb(242, 180, 95)");
  await button(page, "History").click();
  assert.equal(await page.locator("dialog[open]").evaluate(sheet => getComputedStyle(sheet).borderLeftWidth), "2px");
  await page.context().close();
});

/* ---------- keyboard and screen reader ---------- */

test("Escape answers a question with no, and the sheet around the question stays open", async () => {
  await begin(); // with a change of Match that is not published
  const page = await here.admin();
  await openEditor(page, here.url);
  await button(page, "More").click();
  await button(page, "History").click();
  await button(page, "Throw away all changes").click();
  await page.locator("dialog[open] .confirm").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".confirm").waitFor({ state: "detached" });
  assert.equal(await page.locator("dialog[open]").count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "Throw away all changes");
  await page.keyboard.press("Escape");
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  await page.context().close();
});

test("the Tab key reaches everything, it always shows where it is, and it goes on inside a question", async () => {
  const page = await here.admin({ viewport: { width: 1280, height: 800 } });
  const all = page.locator("button, a, input, textarea, select, summary"), reached = new Set<string>();
  const count = await all.evaluateAll(elements => {
    elements.forEach((element, n) => element.setAttribute("data-n", String(n)));
    return elements.filter(element => !(element as HTMLButtonElement).disabled).length;
  });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  for (let n = 0; n <= count; n++) {
    await page.keyboard.press("Tab");
    const { place, shown } = await page.evaluate(() => {
      const element = document.activeElement!, around = [element, element.closest(".field"), element.closest("label")].filter(one => one !== null);
      const shown = around.some(one => getComputedStyle(one).outlineStyle !== "none" && parseFloat(getComputedStyle(one).outlineWidth) >= 3);
      return { place: element.getAttribute("data-n"), shown };
    });
    if (place === null) continue; // after the last one the focus leaves the page once
    assert.ok(shown, place);
    reached.add(place);
  }
  assert.equal(reached.size, count);

  await button(page, "Make a new code").focus();
  await page.keyboard.press("Enter");
  assert.match(await page.evaluate(() => document.activeElement!.textContent!.trim()), /^Make a new team code\?/);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "Keep this one", "the answer that changes nothing comes first");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement!.textContent!.trim()), "Make a new code");
  await page.context().close();
});

test("after everything somebody presses, the keyboard has a place to stand", async () => {
  await begin();
  const page = await here.admin(), press = async (name: string) => {
    await button(page, name).focus();
    await page.keyboard.press("Enter");
  };
  /** The words where the keyboard stands, once the answer of the server is here. */
  const standsAt = async (words: RegExp) => {
    await page.waitForFunction(words => {
      const { activeElement: place } = document;
      return place !== document.body && new RegExp(words).test((place!.getAttribute("aria-label") ?? place!.textContent!).trim() || place!.id);
    }, words.source, { timeout: 5000 });
  };
  await press("Change by hand");
  await standsAt(/^Change Demo event/);
  await press("Close");
  await standsAt(/^Demo event/);
  await press("Type a new event by hand");
  await standsAt(/^A new event/);
  await page.getByRole("textbox", { name: "Teams", exact: true }).fill("9971");
  await press("Throw away");
  await page.waitForTimeout(550);
  await press("Throw it away");
  await standsAt(/^Demo event/);

  await page.getByRole("textbox", { name: "Load an event from The Blue Alliance", exact: true }).fill("2027ilch");
  await press("Load");
  await standsAt(/^Load 2027ilch and make it/);
  await press("Not now");
  await standsAt(/^event-key$/);

  await page.getByLabel("Red 1").fill("Mia");
  await press("Undo");
  await standsAt(/^Who watches/);
  await page.getByLabel("Red 1").fill("Mia");
  await press("Save names");
  await standsAt(/^Who watches/);

  await page.getByRole("textbox", { name: "First name of the new admin", exact: true }).fill("Priya");
  await press("Make a link");
  await standsAt(/^Send this link to Priya/);
  await press("Make another link");
  await standsAt(/^admin-name$/);
  await press("I have looked at them");
  await standsAt(/^Uploads set aside/);
  await press("Put on the phones, Pit");
  await standsAt(/^Pit$/);
  await press("Throw away Climbs that nobody has published yet");
  await standsAt(/^Throw Climbs that nobody has published yet away\?/);
  await page.waitForTimeout(550);
  await press("Throw it away");
  await standsAt(/^Forms$/);
  await page.route("**/api/admin/status", route => route.abort());
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await button(page, "Try again").waitFor();
  await page.unroute("**/api/admin/status");
  await press("Try again");
  await standsAt(/^Setup/);
  await page.context().close();
});

const PRESSED = ["button", "textbox", "link", "combobox"];

test("everything that can be pressed has a name of its own, and it begins with the words on it", async () => {
  await begin(); // the tests above have left more phones and links behind
  const page = await here.admin(), names = (await spokenOn(page)).filter(part => PRESSED.includes(part.role)).map(part => part.name);
  assert.ok(names.length > 30 && names.every(Boolean), names.join(" | "));
  assert.deepEqual(names.filter((name, n) => names.indexOf(name) < n), []);
  const strange = await page.locator("button[aria-label], a[aria-label]").evaluateAll(all =>
    all.filter(one => !one.getAttribute("aria-label")!.startsWith(one.textContent!.trim())).map(one => one.getAttribute("aria-label")));
  assert.deepEqual(strange, [], "people who speak to their phone say what they see");
  await page.context().close();
});

test("a screen reader finds the parts by their titles, and hears questions, outcomes and lines that cannot be read", async () => {
  const page = await here.admin();
  const spoken = async () => (await spokenOn(page)).map(({ role, name, description }) => [role, name, description].filter(Boolean).join(" "));
  const start = await spoken();
  for (const title of ["Event", "Scouts", "Phones and admins", "Forms and screens", "Reports and tables", "Safety"])
    assert.ok(start.includes("region " + title) && start.includes("heading " + title), title);
  assert.ok(start.includes("navigation Parts of this page"));
  const add = start.slice(start.indexOf("heading Add"), start.indexOf("heading Reports and tables"));
  assert.ok(add.includes("status"), "what comes of a press is only said from a place that was there before");

  await button(page, "Make a new code").click();
  assert.ok((await spoken()).includes("group Make a new team code? The old one stops working at once. Phones that have joined stay joined."));
  await button(page, "Keep this one").click();

  await button(page, "Type a new event by hand").click();
  const teams = page.getByRole("textbox", { name: "Teams", exact: true });
  await teams.fill("Bolt Brigade");
  const box = (await spoken()).find(line => line.startsWith("textbox Teams"))!;
  assert.match(box, /One in each line: .* Line 1, “Bolt Brigade”, does not begin with a team number/);
  assert.equal(await teams.evaluate(box => document.getElementById(box.getAttribute("aria-describedby")!.split(" ")[1]!)!.ariaLive), "polite");
  await button(page, "Save").click();
  assert.equal(await page.locator("#event .wide [role=status]").last().textContent(), "Give the event a name.");
  await page.context().close();
});

test("the links to the parts and the lines on top lead to the right title without losing the page", async () => {
  await begin(); // with an upload nobody has looked at
  const page = await here.admin(), address = page.url();
  const reports = (await page.getByRole("link", { name: "Reports and tables" }).first().boundingBox())!;
  assert.ok(reports.y + reports.height < 844 / 3, "whoever looks for the reports reads the word at once");
  for (const [link, title] of [
    [/^Reports and tables$/, "Reports and tables"], [/^Forms and screens$/, "Forms and screens"], [/^Safety$/, "Safety"], [/upload was set aside/, "Safety"], [/phones still hold/, "Phones and admins"],
  ] as const) {
    await page.getByRole("link", { name: link }).click();
    const { words, top } = await page.evaluate(() => {
      const { textContent: words } = document.activeElement!, { top } = document.activeElement!.getBoundingClientRect();
      return { words, top };
    });
    assert.equal(words, title);
    assert.ok(top >= 0 && top < 844, title + " is in sight");
  }
  assert.equal(page.url(), address);
  await page.context().close();
});

test("when the server stops answering, the line about it on top moves nothing that somebody looks at further down", async () => {
  const page = await here.admin(), place = page.getByRole("link", { name: "All reports", exact: true }), top = () => place.evaluate(link => link.getBoundingClientRect().top);
  await place.evaluate(link => link.scrollIntoView({ block: "center" }));
  const before = await top();
  await page.route("**/api/admin/status", route => route.abort());
  await page.evaluate(() => { dispatchEvent(new Event("online")); });
  await page.getByText(/This page shows how it was at/).waitFor();
  await page.waitForTimeout(100);
  const moved = Math.round((await top()) - before);
  assert.ok(Math.abs(moved) <= 1, moved + " px");
  await page.context().close();
});
