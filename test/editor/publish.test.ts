// Publishing: what stops it, what only a person can say first, and what happens when somebody else is quicker or the signal is gone.
// In real Chrome, against the real server. The changes are made without the panel, which has tests of its own.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page, Response, Route } from "playwright-core";
import { designFile, liveDesigns, moveUp } from "../../src/server/db/designs.ts";
import { addEdits, makeDesign, throwAway } from "../../src/server/db/drafts.ts";
import { publish } from "../../src/server/db/publish.ts";
import type { Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { newId } from "../../src/shared/text.ts";
import type { FormDoc, Item, LookDoc, PageDoc } from "../../src/shared/types.ts";
import { counter } from "../help/app.ts";
import { resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { faultsIn, lookNow, make, nextNews, onServer, openEditor, saved, until, type Draft } from "../help/screens/draft.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { AUTO_ID, BROKE_ID, DEFENSE_ID, DRIVER_ID, TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const LAPTOP = { viewport: { width: 1280, height: 900 } }, BIG = "p_965c2df93dd6", FINISH = "p_1132357aff3e"; // the pages of the match form
const SILENT = "The server does not answer. Check the signal and try again.";
const add = (label: string): Edit => ({ do: "add", value: counter("q_" + label.toLowerCase() + "_00", label), home: BIG, after: null });
const rename = (part: string, to: string): Edit => ({ do: "set", part, key: "label", to });

const designOf = async (slug: string) => (await liveDesigns(here.db)).find(design => design.slug === slug)!;
const itemCalled = (doc: FormDoc, label: string): Item | undefined => itemsOf(doc).find(item => item.label === label);
/** Another admin changes something, on another laptop. */
const priyaMakes = (...edits: Edit[]) => addEdits(here.db, "match", { edits: edits.map(edit => ({ ...edit, id: newId("e") })) }, "Priya");

/** An admin with these changes, who has just pressed Publish. */
async function sheetWith(edits: Edit[], slug = "match", more = {}): Promise<{ page: Page; draft: Draft }> {
  const page = await here.admin({ ...LAPTOP, ...more }), draft = await openEditor(page, here.url, slug);
  if (edits.length) await make(draft, ...edits);
  // It opens with what the editor has, and looks at the server at once. What somebody changes before the answer is in it as well.
  const isLook = (answer: Response) => answer.request().method() === "GET" && answer.url().endsWith("/api/admin/designs/" + slug);
  await Promise.all([page.waitForResponse(isLook), button(page, "Publish").click()]);
  await saved(page, draft); // the last changes go out after that
  await hasLooked(page);
  return { page, draft };
}
const sheet = (page: Page) => page.getByRole("dialog");
/** Until then nobody can press Publish in it. */
const hasLooked = (page: Page) => sheet(page).getByText("One moment").waitFor({ state: "detached" });
/** "Added | Fouls | A new column." */
const changes = (page: Page) => page.locator(".changes li").evaluateAll(lines => lines.map(line => {
  const [what, about] = [...line.children] as [Element, Element], small = about.querySelector("small")!;
  return [what, about.firstChild!, small].map(part => part.textContent!.replace(/\s+/g, " ").trim()).join(" | ");
}));
/** An answer to new words. Its name goes on with what it means. */
const answer = (page: Page, name: string) => page.getByRole("button", { name: name + "." });
const note = (page: Page) => page.getByRole("textbox", { name: "What did you change?" });
/** Another screen of the app, without loading it anew. */
const goTo = (page: Page, path: string) => page.evaluate(path => { history.pushState(null, "", path); dispatchEvent(new PopStateEvent("popstate")); }, path);
const isLive = (page: Page, number: number) => page.locator(".said").getByText("Version " + number + " is live.").waitFor();
const standsAt = (page: Page) => page.evaluate(() => document.activeElement!.getAttribute("aria-label") ?? document.activeElement!.textContent!.trim());

/* ---------- what is published ---------- */

test("a change is saved, looked at and published with a note, and this device has the new version at once", async () => {
  const { page, draft } = await sheetWith([add("Fouls")]), before = await designOf("match");
  await page.getByRole("heading", { name: "Publish version 2" }).waitFor();
  assert.deepEqual(await changes(page), ["Added | Fouls | A new column, fouls. Reports saved before this show it as not asked."]);
  await sheet(page).getByText("Scouts read it on their first screen until they save a report on it, for a day at most.").waitFor();
  assert.match(await sheet(page).locator(".playing").innerText(), /^Q\d+ is being played now\. It is better to publish between two matches\.$/);
  await sheet(page).getByText("Phones with signal get version 2 within five minutes, all others when they reconnect. A form that is open is finished as it was started, and every answer counts.").waitFor();
  assert.equal((await designOf("match")).live.id, before.live.id, "looking changes nothing");

  await note(page).fill("Fouls are back");
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  const { live } = await designOf("match");
  assert.deepEqual([live.number, live.by, live.note, itemCalled(live.doc as FormDoc, "Fouls")!.column], [2, "Sam", "Fouls are back", "fouls"]);
  assert.deepEqual((await onServer(here)).edits, []);
  await page.waitForFunction(({ file, canUndo }) => file.value!.versions.length === 2 && !canUndo.value, draft);
  await goTo(page, "/");
  await page.getByText("Fouls are back").waitFor(); // on the Scout screen
  await page.context().close();
});

test("when nobody writes a note, scouts read the first changes, and they stand in the empty box in pale letters", async () => {
  const { page } = await sheetWith([add("Fouls"), rename(DRIVER_ID, "Driver skill"), { do: "set", part: DEFENSE_ID, key: "required", to: true }, { do: "remove", part: BROKE_ID }]);
  const words = "Added Fouls. Driver rank is now Driver skill. Now required: Defense rank. And 1 more change.";
  assert.deepEqual([await note(page).getAttribute("placeholder"), await note(page).inputValue()], [words, ""]);
  await answer(page, "Same question, Driver skill").click();
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  await goTo(page, "/");
  await page.getByText(words).waitFor();
  await page.context().close();
});

test("a long note can be read as a whole before it goes to the scouts once more", async () => {
  const { page, draft } = await sheetWith([add("Fouls")]), long = "Count only what leaves the robot, and ask Sam when you are not sure. ".repeat(3).trim();
  await note(page).fill(long);
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  await make(draft, add("Drops"));
  await button(page, "Publish").click();
  await hasLooked(page);
  assert.equal(await note(page).inputValue(), long + " Added Drops.");
  for (const width of [360, 1280]) {
    await resize(page, width, 800);
    assert.ok(await note(page).evaluate(box => box.scrollWidth <= box.clientWidth && box.scrollHeight <= box.clientHeight), width + " px");
  }
  await page.context().close();
});

test("the good news comes after the sheet is gone, or a screen reader would not hear it", async () => {
  const { page } = await sheetWith([add("Fouls")]), news = await nextNews(page);
  await button(page, "Publish version 2").click();
  assert.deepEqual(await news(), ["Version 2 is live.", false]);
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
  assert.deepEqual(await changes(other), ["Changed | the button color | Saved answers stay as they are."]);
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
  const { page } = await sheetWith([add("Fouls")]);
  assert.equal(await note(page).inputValue(), "Nine new questions. Added Fouls.", "and goes on with what is new now");
  await sheet(page).getByText("They still read the note of version 2.").waitFor();
  await note(page).fill("");
  assert.equal(await note(page).inputValue(), "", "whoever wants it empty can have it empty");
  await page.context().close();
  await here.db.query("update app.design_versions set at = now() - interval '25 hours' where number = 2");
  const { page: next } = await sheetWith([]);
  assert.equal(await note(next).inputValue(), "");
  await next.context().close();
});

test("a table without columns of its own follows the match form, and the sheet says what it will show", async () => {
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[1]!.items.push(counter("q_climbs0001", "Climbs")); return doc; });
  const says = (page: Page) => sheet(page).getByText("Teams will show Climbs in the place of Defense rank.");
  const { page } = await sheetWith([{ do: "move", part: "q_climbs0001", home: FINISH, after: null }]);
  assert.deepEqual((await changes(page)).map(line => line.split(" | ")[0]), ["Reordered"]);
  await says(page).waitFor();
  await page.context().close();
  await publishNow(here, "teams", (doc: PageDoc) => ({ ...doc, items: doc.items.map(item => (item.type === "table" ? { ...item, set: { questions: [AUTO_ID] } } : item)) }));
  const { page: next } = await sheetWith([]);
  await button(next, "Publish version 3").waitFor();
  assert.equal(await says(next).count(), 0, "somebody has picked its columns");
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

test("the sheet says whose work it is that keeps this from going live", async () => {
  await priyaMakes({ do: "add", value: { id: "q_nameless1", type: "counter", label: "", width: "half", set: {} }, home: FINISH, after: null });
  const { page } = await sheetWith([{ do: "set", part: AUTO_ID, key: "help", to: "Only what went in" }]);
  await sheet(page).getByText("1 thing keeps it from going live:").waitFor();
  await sheet(page).getByText(/^1 of 2 changes is by Priya, the last one (just now|1 minute ago)\.$/).waitFor();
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

test("a question mark at the end of the new words is the only mark there", async () => {
  const { page } = await sheetWith([rename(TELEOP_ID, "How many teleop cycles?")]);
  await sheet(page).getByText("Teleop cycles is now How many teleop cycles? Is it still the same question?").waitFor();
  assert.doesNotMatch(await sheet(page).innerText(), /\?\./);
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

test("whoever closes the sheet before the server has answered goes on typing without a break", async () => {
  const { page } = await sheetWith([rename(DRIVER_ID, "Driver skill")]), slow = Promise.withResolvers<void>();
  let looks = 0;
  await page.route("**/api/admin/designs/match", async route => { await slow.promise; await route.continue(); looks++; });
  await answer(page, "Different question, Driver skill").click();
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "detached" });
  await page.waitForFunction(() => !document.querySelector(".rests[inert]"));
  await page.locator("#item-" + AUTO_ID).click();
  const label = page.getByRole("textbox", { name: "Label" });
  await label.click();
  slow.resolve();
  await until(async () => looks > 1, "the second look, after the new question is there");
  await page.waitForTimeout(700); // it would rest and go to the title now
  assert.ok(await label.evaluate(box => box === document.activeElement));
  await page.context().close();
});

test("while the sheet still asks the server a different question has to wait, and its button looks like that", async () => {
  const page = await here.admin(LAPTOP), draft = await openEditor(page, here.url), slow = Promise.withResolvers<void>();
  await make(draft, rename(DRIVER_ID, "Driver skill"));
  await saved(page, draft);
  await page.route("**/api/admin/designs/match", async route => { await slow.promise; await route.continue(); });
  await button(page, "Publish").click();
  await page.waitForFunction(() => !document.querySelector("dialog [inert]"));
  const different = answer(page, "Different question, Driver skill");
  assert.deepEqual(await different.evaluate(button => [button.ariaDisabled, getComputedStyle(button).opacity]), ["true", "0.5"]);
  assert.equal(await different.evaluate(async button => {
    (button as HTMLElement).click();
    await new Promise(done => setTimeout(done)); // after a step the sheet would rest now, and then the keyboard goes to its title
    return button.closest("[inert]") !== null;
  }), false);
  slow.resolve();
  await different.click(); // as soon as it can be pressed
  await sheet(page).getByText("Driver skill starts empty, and Driver rank is retired with its answers.").waitFor();
  await page.context().close();
});

test("whoever types the note while a different question is on its way goes on with that", async () => {
  const { page } = await sheetWith([rename(DRIVER_ID, "Driver skill")]), slow = Promise.withResolvers<void>();
  await page.route(/\/designs\/match(\/edits)?$/, async route => { await slow.promise; await route.continue(); });
  await answer(page, "Different question, Driver skill").click();
  await note(page).fill("Clearer");
  slow.resolve();
  await button(page, "Publish version 2").waitFor();
  await page.keyboard.type(" words");
  assert.equal(await note(page).inputValue(), "Clearer words");
  await page.context().close();
});

test("when two admins say at the same moment that it is a different question, there is one, with what each of them has done", async () => {
  const { page: sam } = await sheetWith([rename(DRIVER_ID, "Driver skill")]), { page: priya } = await sheetWith([], "match", { name: "Priya" });
  await priyaMakes({ do: "set", part: DRIVER_ID, key: "help", to: "Also when it broke down" }); // both sheets are open already
  const both = Promise.withResolvers<void>();
  let said = 0;
  for (const page of [sam, priya]) await page.route("**/edits", async route => { // neither of them hears of the other one before
    if (route.request().postData()!.includes('"add"')) {
      if (++said === 2) both.resolve();
      await both.promise;
    }
    await route.continue();
  });
  await Promise.all([sam, priya].map(page => answer(page, "Different question, Driver skill").click()));
  await Promise.all([sam, priya].map(page => button(page, "Publish version 2").waitFor()));
  const skills = itemsOf((await onServer(here)).doc as FormDoc).filter(({ label }) => label === "Driver skill");
  assert.deepEqual(skills.map(({ id, help }) => [id === DRIVER_ID, help]), [[false, "Also when it broke down"]]);
  await button(sam, "Publish version 2").click();
  await isLive(sam, 2);
  for (const page of [sam, priya]) await page.context().close();
});

/* ---------- somebody else ---------- */

test("the work of somebody else is named, and what she changes while the sheet is open waits for the next version", async () => {
  await priyaMakes(add("Fouls"), { do: "set", part: "q_fouls_00", key: "help", to: "Also those that nobody has called" }, { do: "remove", part: BROKE_ID });
  const { page, draft } = await sheetWith([{ do: "set", part: DEFENSE_ID, key: "width", to: "half" }]);
  await sheet(page).getByText(/^2 of 3 changes are by Priya, the last one (just now|1 minute ago)\.$/).waitFor();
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

test("the news of a publish that comes late does not hide the version that somebody else has published since", async () => {
  const { page } = await sheetWith([add("Fouls")]), done = Promise.withResolvers<void>(), slow = Promise.withResolvers<void>();
  await page.route("**/publish", async route => {
    const answer = await route.fetch();
    done.resolve();
    await slow.promise;
    await route.fulfill({ response: answer });
  });
  await button(page, "Publish version 2").click();
  await done.promise;
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
  await lookNow(page);
  await page.locator(".state").getByText("Version 3 is live").waitFor(); // below the sheet
  await page.route(/\/designs\/match(\/edits)?$/, () => {}); // whatever the editor asks next, no answer comes
  slow.resolve();
  await isLive(page, 2);
  assert.equal(await page.locator(".state b").innerText(), "Version 3 is live");
  await page.context().close();
});

test("a form that somebody throws away while its sheet is open does not go live in the place of the next one with that name", async () => {
  const items = [counter("q_climb1", "Climbs")], pages = [{ id: "p_climb001", title: "Climb", items }];
  const climb = () => makeDesign(here.db, { doc: { kind: "form", title: "Climb", about: "robot", pages } }, "Priya");
  const slug = await climb(), { page } = await sheetWith([], slug);
  await sheet(page).getByText("Priya worked on it too, the last time just now.").waitFor();
  await throwAway(here.db, slug);
  assert.equal(await climb(), slug);
  await button(page, "Publish version 1").click();
  await page.getByText("This form or screen is not there any more. Another one has its place now.").waitFor();
  assert.equal((await designFile(here.db, slug))!.base, null);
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
  await note(page).fill("Clearer words");
  await page.route("**/publish", async route => { // it arrives and is done, but nobody hears of it
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Publish version 2").click();
  await sheet(page).getByText(SILENT).waitFor();
  assert.equal(await note(page).inputValue(), "Clearer words");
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

/* ---------- a slow line ---------- */

test("after a publish the editor and its history speak of the new version at once, however late the next answer comes", async () => {
  const { page } = await sheetWith([add("Fouls")]);
  await page.route(/\/designs\/match(\/edits)?$/, () => {}); // the publish itself comes through
  await button(page, "Publish version 2").click();
  await isLive(page, 2);
  assert.deepEqual(await page.locator(".state > *").allInnerTexts(), ["Version 2 is live", "Nothing to publish"]);
  await button(page, "History").click();
  await sheet(page).getByText("Version 2, live").waitFor();
  assert.equal(await button(page, "Throw away all changes").count(), 0, "that would take off again what is live now");
  await page.context().close();
});

test("whoever closes the sheet before the server has answered hears what has become of it, and of which form", async () => {
  const { page, draft } = await sheetWith([add("Fouls")]);
  const said = (words: string) => page.locator(".said").getByText(words, { exact: true }).waitFor();
  const goOn = async (number: number, answer: (route: Route) => Promise<unknown>) => { // the sheet is closed before the answer comes
    const slow = Promise.withResolvers<void>();
    await page.route("**/publish", async route => { await slow.promise; await answer(route); }, { times: 1 });
    await button(page, "Publish version " + number).click();
    await button(page, "One moment").waitFor();
    await button(page, "Keep editing").click();
    await sheet(page).waitFor({ state: "detached" });
    return slow.resolve;
  };
  const refused = await goOn(2, route => route.continue());
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
  refused();
  await said("Match was not published. Version 2 was published in between, by Sam. Look at it first.");
  await button(page, "Publish").click();
  const lost = await goOn(3, async route => { await route.fetch(); await route.abort(); }); // it is done, and nobody hears of it
  lost();
  await said("It is not sure that Matches was published. " + SILENT);
  await lookNow(page);
  await page.locator(".state").getByText("Version 3 is live").waitFor();
  await make(draft, add("Drops"));
  await button(page, "Publish").click();
  const done = await goOn(4, route => route.continue());
  await page.getByRole("link", { name: "Pit", exact: true }).click();
  await page.waitForFunction(() => document.title.startsWith("Edit Pit"));
  done();
  await said("Version 4 of Matches is live.");
  await page.context().close();
});

test("what somebody changes while a publish is on its way can be taken back afterwards, and what was published cannot", async () => {
  const { page, draft } = await sheetWith([add("Fouls")]), slow = Promise.withResolvers<void>();
  await page.route("**/publish", async route => { await slow.promise; await route.continue(); });
  await button(page, "Publish version 2").click();
  await button(page, "Keep editing").click();
  await sheet(page).waitFor({ state: "detached" });
  await make(draft, { do: "remove", part: AUTO_ID }); // by mistake
  slow.resolve();
  await isLive(page, 2);
  await button(page, "Undo").click();
  assert.deepEqual(await draft.evaluate(({ doc, canUndo }) => [JSON.stringify(doc.value).includes("Auto cycles"), canUndo.value]), [true, false]);
  await page.context().close();
});

test("right after the page was loaded nobody can publish before it is known whether a match is being played", async () => {
  const page = await here.admin(LAPTOP), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/status", async route => { await slow.promise; await route.continue(); });
  const draft = await openEditor(page, here.url);
  await make(draft, add("Fouls"));
  await button(page, "Publish").click();
  await saved(page, draft); // that is the last answer that the sheet needs from the draft
  assert.equal(await button(page, "One moment").count(), 1);
  slow.resolve();
  await button(page, "Publish version 2").waitFor();
  await sheet(page).getByText("is being played now").waitFor();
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
  assert.equal(await sheet(page).getByText(/open is finished|It stays off|being played/).count(), 0);
  await button(page, "Publish version 1").click();
  await isLive(page, 1);
  assert.equal((await designOf(slug)).live.number, 1);
  await page.context().close();
});

test("whoever publishes another form about the same reads which one the scouts get first, and what to do about it", async () => {
  const says = async (title: string, about: FormDoc["about"], words: string, change = async (_: string) => {}) => {
    const doc: FormDoc = { kind: "form", title, about, pages: [{ id: "p_" + about + "0001", title, items: [counter("q_" + about + "0001", "Climbs")] }] };
    const slug = await makeDesign(here.db, { doc }, "Sam");
    await change(slug);
    const { page } = await sheetWith([], slug);
    await sheet(page).getByText(words, { exact: true }).waitFor();
    await page.context().close();
  };
  await says("Pit 2028", "team", "Pit and this form will stand side by side under Pits. In Setup you can take Pit off the phones.");
  await says("Match 2028", "robot", "Start scouting opens Match, because it stands above this one. In Setup you can move this one up or take Match off the phones.");
  await says("Match 2029", "robot", "Start scouting will open this form, because it stands above Match.", async slug => {
    for (let n = 0; n < 5; n++) await moveUp(here.db, slug); // above all other forms
  });
});

test("the sheet opens in its full size, and publishes nothing before all of it is saved and looked at anew", async () => {
  const page = await here.admin(LAPTOP), draft = await openEditor(page, here.url), gate = Promise.withResolvers<void>();
  await saved(page, draft);
  await page.route("**/api/admin/designs/match**", async route => { await gate.promise; await route.continue(); });
  await make(draft, add("Fouls"));
  await button(page, "Publish").click();
  await button(page, "One moment").waitFor();
  assert.equal((await changes(page)).length, 1);
  const high = () => sheet(page).evaluate(sheet => sheet.getBoundingClientRect().height), before = await high();
  gate.resolve();
  await button(page, "Publish version 2").waitFor();
  assert.equal(await high(), before);
  for (const [width, height] of [[844, 390], [390, 844], [360, 640]] as const) {
    await resize(page, width, height);
    const [main, other] = await page.locator(".steps button").evaluateAll(all => all.map(one => one.getBoundingClientRect().height));
    assert.equal(main, other, "two buttons beside each other, at " + width + " px");
  }
  await page.context().close();
});

test("the box about new words has an edge that can be seen, also when the button color is that of the sheet", async () => {
  await publishNow(here, "look", (doc: LookDoc) => ({ ...doc, accent: doc.panel }));
  const { page } = await sheetWith([rename(DRIVER_ID, "Driver skill")]);
  const [edge, width, around] = await page.locator(".new-words").evaluate(box => {
    const { borderTopColor, borderTopWidth } = getComputedStyle(box);
    return [borderTopColor, borderTopWidth, getComputedStyle(box.closest("dialog")!).backgroundColor];
  });
  assert.ok(edge !== around && width === "2px", [edge, width, around].join());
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
