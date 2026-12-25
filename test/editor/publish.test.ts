// Publishing: what stops it, what only a person can say first, and what happens when somebody else is quicker or the signal is gone.
// In real Chrome, against the real server. The changes are made without the panel, which has tests of its own.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile, liveDesigns } from "../../src/server/db/designs.ts";
import { addEdits } from "../../src/server/db/drafts.ts";
import { publish } from "../../src/server/db/publish.ts";
import type { Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { newId } from "../../src/shared/text.ts";
import type { FormDoc, Item, LookDoc } from "../../src/shared/types.ts";
import { counter } from "../help/app.ts";
import { resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { faultsIn, lookNow, make, onServer, openEditor, saved, until, type Draft } from "../help/screens/draft.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { AUTO_ID, BROKE_ID, DEFENSE_ID, DRIVER_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const LAPTOP = { viewport: { width: 1280, height: 900 } }, BIG = "p_965c2df93dd6"; // the first page of the match form
const SILENT = "The server does not answer. Check the signal and try again.";
const add = (label: string): Edit => ({ do: "add", value: counter("q_" + label.toLowerCase() + "_00", label), home: BIG, after: null });
const rename = (part: string, to: string): Edit => ({ do: "set", part, key: "label", to });

const designOf = async (slug: string) => (await liveDesigns(here.db)).find(design => design.slug === slug)!;
const itemCalled = (doc: FormDoc, label: string): Item | undefined => itemsOf(doc).find(item => item.label === label);
/** Another admin changes something, on another laptop. */
const priyaMakes = (...edits: Edit[]) => addEdits(here.db, "match", edits.map(edit => ({ ...edit, id: newId("e") })), "Priya");

/** An admin with these changes, who has just pressed Publish. */
async function sheetWith(edits: Edit[], slug = "match", more = {}): Promise<{ page: Page; draft: Draft }> {
  const page = await here.admin({ ...LAPTOP, ...more }), draft = await openEditor(page, here.url, slug);
  if (edits.length) await make(draft, ...edits);
  await button(page, "Publish").click();
  await page.getByText("Looking at what has changed").waitFor({ state: "detached" });
  return { page, draft };
}
const sheet = (page: Page) => page.getByRole("dialog");
/** "Added | Fouls | A new column." */
const changes = (page: Page) => page.locator(".changes li").evaluateAll(lines => lines.map(line => {
  const [what, about] = [...line.children] as [Element, Element], small = about.querySelector("small")!;
  return [what, about.firstChild!, small].map(part => part.textContent!.replace(/\s+/g, " ").trim()).join(" | ");
}));
/** An answer to new words. Its name goes on with what it means. */
const answer = (page: Page, name: string) => page.getByRole("button", { name: name + "." });
const isLive = (page: Page, number: number) => page.locator(".said").getByText("Version " + number + " is live.").waitFor();
const standsAt = (page: Page) => page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent!.trim());

/* ---------- what is published ---------- */

test("a change is saved, looked at and published with a note, and this device has the new version at once", async () => {
  const { page, draft } = await sheetWith([add("Fouls")]), before = await designOf("match");
  await page.getByRole("heading", { name: "Publish version 2" }).waitFor();
  assert.deepEqual(await changes(page), ["Added | Fouls | A new column, fouls. Reports saved before this show it as not asked."]);
  await sheet(page).getByText("Scouts read it on their first screen for a day.").waitFor();
  await sheet(page).getByText(/Q\d+ is being played now\. Phones without signal keep version 1 until they reconnect\./).waitFor();
  await sheet(page).getByText("Phones with signal get version 2 within five minutes, all others when they reconnect. A form that is open is finished as it was started, and every answer counts.").waitFor();
  assert.equal((await designOf("match")).live.id, before.live.id, "looking changes nothing");

  await page.getByRole("textbox", { name: "What did you change?" }).fill("Fouls are back");
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  const { live } = await designOf("match");
  assert.deepEqual([live.number, live.by, live.note, itemCalled(live.doc as FormDoc, "Fouls")!.column], [2, "Sam", "Fouls are back", "fouls"]);
  assert.deepEqual((await onServer(here)).edits, []);
  await page.waitForFunction(({ file, canUndo }) => file.value!.versions.length === 2 && !canUndo.value, draft);
  await page.evaluate(() => { history.pushState(null, "", "/"); dispatchEvent(new PopStateEvent("popstate")); });
  await page.getByText("Fouls are back").waitFor(); // on the Scout screen
  await page.context().close();
});

test("when somebody else has published all of it already, it says so, and there is nothing to press", async () => {
  const page = await here.admin(LAPTOP), draft = await openEditor(page, here.url);
  await make(draft, add("Fouls"));
  await saved(page, draft);
  const { base } = (await designFile(here.db, "match"))!, { doc, edits } = await onServer(here);
  await publish(here.db, "match", { doc, base, same: [], note: "", edits: edits.map(({ id }) => id) }, "Priya");
  await button(page, "Publish").click();
  await sheet(page).getByText("This is the same as version 2, so there is nothing to publish.").waitFor();
  assert.equal(await sheet(page).getByRole("button").count(), 1);
  await button(page, "Keep editing").click();
  await sheet(page).waitFor({ state: "detached" });
  await page.context().close();
});

test("without a match on the field nobody is warned, and nobody warns about a look or a screen", async () => {
  const { page: other } = await sheetWith([{ do: "set", part: "", key: "accent", to: "#336699" }], "look");
  assert.deepEqual(await changes(other), ["Changed | Button color | Screens only."]);
  assert.equal(await sheet(other).getByText("is being played now").count(), 0);
  await sheet(other).getByText("Admins read it under History.").waitFor();
  await button(other, "Publish version 2").click();
  await isLive(other, 2);
  assert.equal(((await designOf("look")).live.doc as LookDoc).accent, "#336699");
  await other.context().close();
  await here.db.query("update app.events set typed = jsonb_set(typed, '{matches}', '[]')");
  const { page } = await sheetWith([add("Fouls")]);
  await sheet(page).getByText("Phones with signal get version 2").waitFor();
  assert.equal(await sheet(page).getByText("is being played now").count(), 0);
  await page.context().close();
});

test("a second note on the same day begins with the first one, because scouts still read it", async () => {
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
  await here.db.query("alter table app.design_versions disable trigger all; update app.design_versions set note = 'Nine new questions' where number = 2");
  const { page } = await sheetWith([add("Fouls")]), note = page.getByRole("textbox", { name: "What did you change?" });
  assert.equal(await note.inputValue(), "Nine new questions");
  await sheet(page).getByText("They still read what stands there from version 2.").waitFor();
  await note.fill("");
  assert.equal(await note.inputValue(), "", "whoever wants it empty can have it empty");
  await page.context().close();
  await here.db.query("update app.design_versions set at = now() - interval '25 hours' where number = 2");
  const { page: next } = await sheetWith([]);
  assert.equal(await next.getByRole("textbox", { name: "What did you change?" }).inputValue(), "");
  await next.context().close();
});

/* ---------- what stops it ---------- */

test("everything that stops it is a way to the box where it is put right", async () => {
  const nameless: Item = { id: "q_nameless1", type: "counter", label: "", width: "half", set: {} };
  const { page, draft } = await sheetWith([{ do: "add", value: nameless, home: "p_1132357aff3e", after: null }, { do: "set", part: "", key: "title", to: "" }]);
  await sheet(page).getByText("2 things keep it from going live:").waitFor();
  assert.deepEqual(await sheet(page).getByRole("listitem").allTextContents(), ["The form has no title", "A counter has no label"]);
  assert.equal(await sheet(page).getByRole("button", { name: /^(Publish version|Answer)/ }).count(), 0);
  for (const [stop, box, words] of [["A counter has no label", "Label", "Climbs"], ["The form has no title", "Title", "Matches"]] as const) {
    if (!(await sheet(page).count())) await button(page, "Publish").click();
    await sheet(page).getByRole("button", { name: stop }).click();
    await sheet(page).waitFor({ state: "detached" });
    const place = page.getByRole("textbox", { name: box, exact: true });
    await until(() => place.evaluate(box => box === document.activeElement), "the keyboard in the box " + box);
    await page.keyboard.type(words);
  }
  await saved(page, draft);
  const { doc } = await onServer(here);
  assert.deepEqual([(doc as FormDoc).title, itemCalled(doc as FormDoc, "Climbs")?.id], ["Matches", nameless.id]);
  await page.context().close();
});

/* ---------- new words ---------- */

test("new words must be answered first, and something that means something else starts anew under a new id", async () => {
  const { page, draft } = await sheetWith([rename(DRIVER_ID, "Driver skill"), rename(DEFENSE_ID, "Defense")]);
  await sheet(page).getByText("Driver rank is now Driver skill. Is it still the same question?").waitFor();
  await sheet(page).getByText(/\d+ saved answers stay with it/).first().waitFor();
  await button(page, "Answer the 2 questions first").click();
  assert.match(await standsAt(page), /^Same question, Driver skill\. \d+ saved answers stay with it$/, "it leads to the first one");
  assert.equal((await designOf("match")).live.number, 1);

  await answer(page, "Different question, Driver skill").click();
  await sheet(page).getByText("Driver skill starts empty, and Driver rank is retired with its answers.").waitFor();
  await button(page, "Answer the question first").waitFor();
  const list = await changes(page);
  assert.ok(list.includes("Added | Driver skill | A new column, driver_skill. Reports saved before this show it as not asked."), list.join("\n"));
  assert.ok(list.some(line => /^Retired \| Driver rank \| No longer asked\. Its \d+ saved answers stay in the data\. Team page still has a tile for it\. Change it after this is live\.$/.test(line)), list.join("\n"));
  assert.ok(itemCalled((await onServer(here)).doc as FormDoc, "Driver skill")!.id !== DRIVER_ID, "the other admins see it as well");

  await button(page, "Take that back").click(); // somebody thinks again
  await button(page, "Answer the 2 questions first").waitFor();
  assert.equal(itemCalled((await onServer(here)).doc as FormDoc, "Driver skill")!.id, DRIVER_ID);
  await answer(page, "Different question, Driver skill").click();
  await button(page, "Answer the question first").waitFor();
  await answer(page, "Same question, Defense").click();
  assert.equal(await answer(page, "Same question, Defense").getAttribute("aria-pressed"), "true");
  await button(page, "Publish version 2").click();
  await isLive(page, 2);

  const { live, asked } = await designOf("match"), next = live.doc as FormDoc, skill = itemCalled(next, "Driver skill")!;
  assert.match(skill.id, /^q_[0-9a-f]{12}$/);
  assert.deepEqual([skill.column, itemCalled(next, "Defense")!.id, itemCalled(next, "Defense")!.column], ["driver_skill", DEFENSE_ID, "defense_rank"]);
  assert.deepEqual(asked.filter(q => q.id === DRIVER_ID).map(q => [q.label, q.until]), [["Driver rank", 1]]);
  await saved(page, draft);
  await page.context().close();
});

test("an option that means something else gets a new id, and one that only got a better name keeps its own", async () => {
  const language = itemCalled((await designOf("pit")).live.doc as FormDoc, "Programming language")!, [java, cpp] = language.options!;
  const { page } = await sheetWith([rename(java!.id, "Kotlin"), rename(cpp!.id, "C++ or C")], "pit");
  await sheet(page).getByText("In Programming language, Java is now Kotlin. Does it still mean the same?").waitFor();
  await answer(page, "Different answer, Kotlin").click();
  await answer(page, "Same answer, C++ or C").click();
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  const { live, asked } = await designOf("pit"), options = itemCalled(live.doc as FormDoc, "Programming language")!.options!;
  assert.deepEqual(options.map(option => option.label), ["Kotlin", "C++ or C", "Python", "LabVIEW"]);
  assert.match(options[0]!.id, /^o_[0-9a-f]{12}$/);
  assert.equal(options[1]!.id, cpp!.id);
  const old = asked.find(q => q.id === language.id)!.options.find(option => option.id === java!.id)!;
  assert.equal(old.label, "Java", "old answers keep the old word");
  await page.context().close();
});

test("when a question starts anew, nobody is asked about its options any more", async () => {
  const language = itemCalled((await designOf("pit")).live.doc as FormDoc, "Programming language")!;
  const { page } = await sheetWith([rename(language.id, "Drivetrain"), rename(language.options![0]!.id, "Swerve")], "pit");
  await button(page, "Answer the 2 questions first").waitFor();
  await answer(page, "Different question, Drivetrain").click();
  await button(page, "Publish version 2").waitFor();
  assert.equal(await sheet(page).getByText("Does it still mean the same?").count(), 0);
  await page.context().close();
});

test("two quick taps on Different question make one new question, and press nothing that comes in its place", async () => {
  const { page } = await sheetWith([rename(AUTO_ID, "Auto fuel"), rename(DRIVER_ID, "Driver skill")]);
  await answer(page, "Different question, Auto fuel").dblclick();
  await button(page, "Answer the question first").waitFor();
  assert.equal(await answer(page, "Same question, Driver skill").getAttribute("aria-pressed"), "false");
  assert.deepEqual(itemsOf((await onServer(here)).doc as FormDoc).map(({ label }) => label).filter(label => label === "Auto fuel"), ["Auto fuel"]);
  await page.context().close();
});

/* ---------- somebody else ---------- */

test("the work of somebody else is named, and what she changes while the sheet is open waits for the next version", async () => {
  await priyaMakes(add("Fouls"), { do: "set", part: "q_fouls_00", key: "help", to: "Also those that nobody has called" }, { do: "remove", part: BROKE_ID });
  const { page, draft } = await sheetWith([{ do: "set", part: DEFENSE_ID, key: "width", to: "half" }]);
  await sheet(page).getByText(/^2 of these changes are by Priya, the last one (just now|1 minute ago)\.$/).waitFor();
  await priyaMakes(add("Climbs"));
  await lookNow(page);
  await page.waitForFunction(({ doc }) => JSON.stringify(doc.value).includes("Climbs"), draft); // the editor below the sheet has it already
  assert.doesNotMatch((await changes(page)).join(), /Climbs/);
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  const { live } = await designOf("match"), { doc, edits } = await onServer(here);
  assert.deepEqual([itemCalled(live.doc as FormDoc, "Fouls")?.label, itemCalled(live.doc as FormDoc, "Climbs")], ["Fouls", undefined]);
  assert.deepEqual([itemCalled(doc as FormDoc, "Climbs")?.label, edits.length], ["Climbs", 1]);
  await page.context().close();
});

test("a publish by somebody else in between stops this one: the list is new, nothing is lost, and nothing goes out unread", async () => {
  const { page } = await sheetWith([add("Drops")]);
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[0]!.items.push(counter("q_fouls0001", "Fouls")); return doc; });
  await button(page, "Publish version 2").dblclick(); // the second tap must not publish a list that nobody has read
  await sheet(page).getByText("Version 2 was published in between, by Sam. Look at it first.").waitFor();
  await page.getByRole("heading", { name: "Publish version 3" }).waitFor();
  await page.waitForFunction(() => document.activeElement!.tagName === "H2"); // so that Enter, pressed once more, publishes nothing either
  assert.deepEqual((await changes(page)).map(line => line.split(" | ").slice(0, 2)), [["Added", "Drops"]]);
  assert.equal((await designOf("match")).live.number, 2);
  await button(page, "Publish version 3").click();
  await isLive(page, 3);
  const live = (await designOf("match")).live.doc as FormDoc;
  assert.ok(itemCalled(live, "Fouls") && itemCalled(live, "Drops"));
  await page.context().close();
});

test("a form or a screen that is off the phones stays off them, and the sheet says so", async () => {
  for (const [slug, what] of [["pit", "form"], ["board", "screen"]] as const) {
    await putAway(here, slug);
    const { page } = await sheetWith([{ do: "set", part: "", key: "title", to: "Another title" }], slug);
    await sheet(page).getByText("This " + what + " is off the phones. It stays off them.").waitFor();
    await button(page, "Publish version 2").click();
    await isLive(page, 2);
    assert.equal(await designOf(slug), undefined, "no phone has it");
    await page.context().close();
  }
});

/* ---------- no signal ---------- */

test("without signal it says so, and Try again goes on where it was", async () => {
  const page = await here.admin(LAPTOP), draft = await openEditor(page, here.url);
  await saved(page, draft);
  await page.route("**/api/**", route => route.abort());
  await make(draft, add("Fouls"));
  await button(page, "Publish").click();
  await sheet(page).getByText(SILENT).waitFor();
  assert.equal(await page.getByRole("button", { name: /^Publish version/ }).count(), 0);
  await page.unroute("**/api/**");
  await button(page, "Try again").click();
  await button(page, "Publish version 2").waitFor();
  await until(async () => await standsAt(page) === "Publish version 2", "the keyboard at the title");
  assert.deepEqual((await changes(page)).length, 1);
  await page.context().close();
});

test("everything typed stays when an answer gets lost, and pressing again publishes once", async () => {
  const { page } = await sheetWith([rename(DRIVER_ID, "Driver skill")]);
  await answer(page, "Same question, Driver skill").click();
  await page.getByRole("textbox", { name: "What did you change?" }).fill("Clearer words");
  await page.route("**/publish", async route => { // it arrives and is done, but nobody hears of it
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Publish version 2").click();
  await sheet(page).getByText(SILENT).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "What did you change?" }).inputValue(), "Clearer words");
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  const { versions } = (await designFile(here.db, "match"))!;
  assert.deepEqual(versions.map(version => [version.number, version.note]), [[2, "Clearer words"], [1, "First version"]]);
  await page.context().close();
});

test("a second tap on Publish publishes nothing twice", async () => {
  const { page } = await sheetWith([add("Fouls")]);
  let calls = 0;
  page.on("request", request => { if (request.url().endsWith("/publish")) calls++; });
  await button(page, "Publish version 2").dblclick();
  await isLive(page, 2);
  assert.deepEqual([calls, (await designFile(here.db, "match"))!.versions.length], [1, 2]);
  await page.context().close();
});

/* ---------- a first version, and how it looks ---------- */

test("a new form begins on the phones with its first version", async () => {
  const page = await here.admin(LAPTOP);
  const { slug } = await page.evaluate(() => fetch("/api/admin/designs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ doc: { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb001", title: "Climb", items: [] }] } }),
  }).then(answer => answer.json())) as { slug: string };
  const draft = await openEditor(page, here.url, slug);
  await button(page, "Publish").click();
  await sheet(page).getByRole("button", { name: "The form asks nothing" }).waitFor();
  await button(page, "Keep editing").click();
  await make(draft, { do: "add", value: counter("q_climbs001", "Climbs"), home: "p_climb001", after: null });
  await button(page, "Publish").click();
  await button(page, "Publish version 1").waitFor();
  assert.deepEqual(await changes(page), ["First version | Climb | It has no answers yet."]);
  assert.equal(await sheet(page).getByText(/open is finished|off the phones|being played/).count(), 0);
  await button(page, "Publish version 1").click();
  await isLive(page, 1);
  assert.equal((await designOf(slug)).live.number, 1);
  await page.context().close();
});

test("the sheet is big enough and readable in every look, from 360 px on, with everything open that can be open", async () => {
  await priyaMakes(add("Fouls"), { do: "remove", part: BROKE_ID });
  const { page } = await sheetWith([
    rename(DRIVER_ID, "How well did the driver keep out of the way of all the other robots?"), rename(DEFENSE_ID, "Defense"), rename(AUTO_ID, "Auto fuel"),
  ]);
  await answer(page, "Different question, Auto fuel").click();
  await answer(page, "Same question, Defense").click();
  await page.getByText("Take that back").waitFor();
  for (const [name, look] of Object.entries(looks)) {
    await publishNow(here, "look", () => look);
    await page.evaluate(() => { dispatchEvent(new Event("online")); });
    await page.waitForFunction(ground => document.documentElement.style.getPropertyValue("--ground") === ground, look.ground);
    for (const [width, height, letters] of [[360, 640, "100%"], [390, 844, "100%"], [390, 844, "200%"], [1280, 800, "100%"]] as const) {
      await resize(page, width, height, letters);
      assert.deepEqual(await faultsIn(page, "dialog"), [], [name, width, letters].join(" "));
    }
  }
  await page.context().close();
});
