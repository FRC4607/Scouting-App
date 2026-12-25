// Sizes, colors, the keyboard and what a screen reader gets, with everything open that can be open. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import type { FormDoc } from "../../src/shared/types.ts";
import { liveDesigns } from "../../src/server/db/designs.ts";
import { saveSetting } from "../../src/server/db/settings.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow } from "../help/screens/event.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const here = setup({ begin });

/** The demo event, and something wrong in every part. */
async function begin(): Promise<void> {
  await here.fresh();
  const mia = await here.scout("Mia", 2), at = new Date().toISOString();
  await here.scout("Maximiliana-Alexandra of Bolt Brigade", 1);
  await mia("PUT", "/api/reports/" + crypto.randomUUID(), { report: null, hash: "", clock: "" });
  await publishNow(here, "ranking", doc => ({ ...doc, title: "Ranking of both alliances" }));
  const problem = "The second machine cannot be reached. Phones keep their copies until it has everything.";
  await saveSetting(here.db, "backup", { at, copiedAt: null, triedAt: at, place: null, problem });
}
after(() => assert.deepEqual(here.problems, []));

async function pickForm(page: Page, title: string, slug: string, change: (doc: FormDoc) => void): Promise<void> {
  const doc = structuredClone((await liveDesigns(here.db)).find(design => design.slug === slug)!.live.doc) as FormDoc;
  change(doc);
  const file = { name: slug + ".json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) };
  await page.getByLabel("Publish from a file, " + title, { exact: true }).setInputFiles(file);
}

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
  await pickForm(page, "Match", "match", doc => {
    doc.pages[1]!.items[0]!.label = "How well did the driver keep out of the way of all the other robots?";
    doc.pages[1]!.items[1]!.label = "Defense";
  });
  await page.getByRole("button", { name: "Different question, Defense." }).click();
  await pickForm(page, "Pit", "pit", doc => { doc.title = ""; });
  await page.getByText("This file cannot go live:").waitFor();
  await button(page, "Make new links").click();
  await sayYes(page, "Make new links");
  await page.locator("#tables .copy").first().waitFor();
  await button(page, "Switch all links off").click();
  await button(page, "Take off the phones Ranking of both alliances").click();
  await button(page, "Other versions, Ranking of both alliances").click();
  await button(page, "Go to version 1, Ranking of both alliances").waitFor();
  await page.getByText("How to connect").click();
  await page.getByText("Looking at what this file changes").waitFor({ state: "detached" });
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

/* ---------- keyboard and screen reader ---------- */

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
  await press("Other versions, Ranking of both alliances");
  await standsAt(/^Other versions/);
  await press("Go to version 1, Ranking of both alliances");
  await standsAt(/^(Publish|Version 3 of) Ranking of both alliances/);
  await press("Cancel");
  await standsAt(/^Publish from a file, Ranking of both alliances/);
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
  for (const title of ["Event", "Scouts", "Phones and admins", "Forms", "Tables", "Safety"])
    assert.ok(start.includes("region " + title) && start.includes("heading " + title), title);
  assert.ok(start.includes("navigation Parts of this page"));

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
  for (const [link, title] of [
    [/^Forms$/, "Forms"], [/^Safety$/, "Safety"], [/upload was set aside/, "Safety"], [/phones still hold/, "Phones and admins"],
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
