// The forms: download one, print it, and publish it from a file. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import type { DesignFile } from "../../src/shared/api.ts";
import { itemsOf } from "../../src/shared/form.ts";
import type { FormFile } from "../../src/shared/formfile.ts";
import type { FormDoc, Item } from "../../src/shared/types.ts";
import { liveDesigns } from "../../src/server/db/designs.ts";
import { hashOf, newId } from "../../src/shared/text.ts";
import { sealed } from "../help/app.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const designOf = async (slug: string) => (await liveDesigns(here.db)).find(design => design.slug === slug)!;
const itemCalled = (doc: FormDoc, label: string): Item => itemsOf(doc).find(item => item.label === label)!;

/** The file an admin downloads. */
async function download(page: Page, title: string): Promise<{ name: string; file: FormFile }> {
  const [coming] = await Promise.all([page.waitForEvent("download"), button(page, "Download file, " + title).click()]);
  return { name: coming.suggestedFilename(), file: JSON.parse(readFileSync(await coming.path(), "utf8")) };
}
/** Picks a file that was changed on the way. */
async function pick(page: Page, title: string, content: unknown, name = "changed.json"): Promise<void> {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  const file = { name, mimeType: "application/json", buffer: Buffer.from(text) };
  await page.getByLabel("Publish from a file, " + title, { exact: true }).setInputFiles(file);
}
/** An answer to new words. Its name goes on with what it means. */
const choice = (page: Page, name: string) => page.getByRole("button", { name: name + "." });
/** "Added | Fouls | A new column." */
const changes = (page: Page) => page.locator(".changes li").evaluateAll(lines =>
  lines.map(line => [...line.children].map(part => part.textContent!.trim()).join(" | ")));
const counter = (id: string, label: string): Item => ({ id, type: "counter", label, width: "half", set: {} });

test("every form says which version is live, who published it and when, and leads to its printed sheets", async () => {
  const page = await here.admin();
  assert.deepEqual(await page.locator("#forms h3").allTextContents(), ["Match", "Pit", "Ranking", "Look of the app", "Add a form"]);
  assert.equal(await page.getByText(/Version 1, published today at \d+:\d\d [AP]M by First start\./).count(), 4);
  assert.equal(await page.getByRole("link", { name: "Print sheets, Match" }).getAttribute("href"), "/print/match");
  assert.equal(await page.getByRole("link", { name: /^Print sheets/ }).count(), 3, "nobody prints a look");
  assert.equal(await page.getByRole("button", { name: /^Other versions/ }).count(), 0, "there are none yet");
  await page.context().close();
});

test("a form is downloaded, changed, looked at and published, and this device has the new version at once", async () => {
  const page = await here.admin(), { name, file } = await download(page, "Match"), before = await designOf("match");
  assert.equal(name, "match-version-1.json");
  assert.deepEqual(file, { slug: "match", base: before.live.id, doc: before.live.doc });

  (file.doc as FormDoc).pages[0]!.items.push(counter("q_fouls0001", "Fouls"));
  await pick(page, "Match", file);
  await page.getByRole("heading", { name: "Version 2 of Match" }).waitFor();
  await page.getByText("From changed.json").waitFor();
  assert.deepEqual(await changes(page), ["Added | Fouls | A new column, fouls. Reports saved before this show it as not asked."]);
  await page.getByText("Scouts read it on their first screen for a day.").waitFor();
  await page.getByText(/Q\d+ is being played now\. Phones without signal keep version 1 until they reconnect\./).waitFor();
  assert.equal((await designOf("match")).live.id, before.live.id, "looking changes nothing");

  await page.getByRole("textbox", { name: "What did you change?" }).fill("Fouls are back");
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();
  await page.getByText(/Version 2, published today at .* by Sam\./).waitFor();
  await page.getByText("Fouls are back").waitFor();
  const { live } = await designOf("match");
  assert.deepEqual([live.number, live.by, live.note, itemCalled(live.doc as FormDoc, "Fouls").column], [2, "Sam", "Fouls are back", "fouls"]);
  await page.context().close();
});

test("without a match on the field it says only when the phones get the new version", async () => {
  await here.db.query("update app.events set typed = jsonb_set(typed, '{matches}', '[]')");
  const page = await here.admin(), { file } = await download(page, "Pit");
  (file.doc as FormDoc).title = "Pits";
  await pick(page, "Pit", file);
  await page.getByText("Phones with signal get version 2 within five minutes, all others when they reconnect.").waitFor();
  assert.equal(await page.getByText("is being played now").count(), 0);
  await page.context().close();
});

test("new words must be answered first, and something that means something else starts anew under a new id", async () => {
  const page = await here.admin(), { file } = await download(page, "Match"), old = file.doc as FormDoc;
  const driver = itemCalled(old, "Driver rank"), defense = itemCalled(old, "Defense rank");
  const doc = structuredClone(old);
  itemCalled(doc, "Driver rank").label = "Driver skill";
  itemCalled(doc, "Defense rank").label = "Defense";
  await pick(page, "Match", { ...file, doc });
  await page.getByText("Driver rank is now Driver skill. Is it still the same question?").waitFor();
  await page.getByText(/\d+ saved answers stay with it/).first().waitFor();
  await button(page, "Answer the 2 questions first").click();
  const place = await page.evaluate(() => document.activeElement!.getAttribute("aria-label")!);
  assert.match(place, /^Same question, Driver skill\. \d+ saved answers stay with it$/, "it leads to the first one");
  assert.equal((await designOf("match")).live.number, 1);

  await choice(page, "Different question, Driver skill").click();
  await page.waitForFunction(() => document.querySelector(".changes")!.textContent!.includes("Retired"));
  const list = await changes(page);
  assert.ok(list.includes("Added | Driver skill | A new column, driver_skill. Reports saved before this show it as not asked."), list.join("\n"));
  assert.ok(list.some(line => /^Retired \| Driver rank \| No longer asked\. Its \d+ saved answers stay in the data\.$/.test(line)), list.join("\n"));
  await button(page, "Answer the question first").waitFor();
  await choice(page, "Same question, Driver skill").click(); // somebody thinks again
  await page.waitForFunction(() => !document.querySelector(".changes")!.textContent!.includes("Retired"));
  await choice(page, "Different question, Driver skill").click();
  await choice(page, "Same question, Defense").click();
  await page.waitForFunction(() => document.querySelector(".changes")!.textContent!.includes("Retired"));
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();

  const { live, asked } = await designOf("match"), next = live.doc as FormDoc, skill = itemCalled(next, "Driver skill");
  assert.notEqual(skill.id, driver.id);
  assert.match(skill.id, /^q_[0-9a-f]{12}$/);
  assert.deepEqual([skill.column, itemCalled(next, "Defense").id, itemCalled(next, "Defense").column], ["driver_skill", defense.id, "defense_rank"]);
  assert.deepEqual(asked.filter(q => q.id === driver.id).map(q => [q.label, q.until]), [["Driver rank", 1]]);
  await page.context().close();
});

test("an option that means something else gets a new id, and one that only got a better name keeps its own", async () => {
  const page = await here.admin(), { file } = await download(page, "Pit"), doc = file.doc as FormDoc;
  const language = itemCalled(doc, "Programming language"), [java, cpp] = structuredClone(language.options!) as [Item, Item];
  Object.assign(language.options![0]!, { label: "Kotlin" });
  Object.assign(language.options![1]!, { label: "C++ or C" });
  await pick(page, "Pit", file);
  await page.getByText("In Programming language, Java is now Kotlin. Does it still mean the same?").waitFor();
  await choice(page, "Different answer, Kotlin").click();
  await choice(page, "Same answer, C++ or C").click();
  await page.waitForFunction(() => document.querySelector(".changes")!.textContent!.includes("Retired option"));
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();
  const { live, asked } = await designOf("pit"), options = itemCalled(live.doc as FormDoc, "Programming language").options!;
  assert.deepEqual(options.map(option => option.label), ["Kotlin", "C++ or C", "Python", "LabVIEW"]);
  assert.match(options[0]!.id, /^o_[0-9a-f]{12}$/);
  assert.notEqual(options[0]!.id, java.id);
  assert.equal(options[1]!.id, cpp.id);
  const old = asked.find(q => q.id === language.id)!.options.find(option => option.id === java.id)!;
  assert.equal(old.label, "Java", "old answers keep the old word");
  await page.context().close();
});

test("when a question starts anew, nobody is asked about its options any more", async () => {
  const page = await here.admin(), { file } = await download(page, "Pit"), language = itemCalled(file.doc as FormDoc, "Programming language");
  language.label = "Drivetrain";
  language.options![0]!.label = "Swerve";
  await pick(page, "Pit", file);
  await button(page, "Answer the 2 questions first").waitFor();
  await choice(page, "Different question, Drivetrain").click();
  await button(page, "Publish version 2").waitFor();
  assert.equal(await page.getByText("Does it still mean the same?").count(), 0);
  await page.context().close();
});

test("everything that stops a file is said in the words of the server, and nothing can be published then", async () => {
  const page = await here.admin(), { file } = await download(page, "Match"), doc = structuredClone(file.doc) as FormDoc;
  doc.title = "";
  doc.pages[1]!.items.push(structuredClone(doc.pages[0]!.items[0]!));
  await pick(page, "Match", { ...file, doc });
  await page.getByText("This file cannot go live:").waitFor();
  assert.deepEqual(await page.locator("#forms .wide .rows li").allTextContents(), [
    "The form has no title.",
    "Auto cycles uses the same id as something else on this form. What is copied needs an id of its own, for example q_auto_cycles.",
  ]);
  assert.equal(await page.getByRole("button", { name: /^Publish version/ }).count(), 0);
  await button(page, "Cancel").click();
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("aria-label")), "Publish from a file, Match");

  await pick(page, "Match", "{ broken");
  await page.getByText("This file is damaged or is not a form.").waitFor();
  await pick(page, "Match", { slug: "pit", base: "v_1", doc });
  await page.getByText("This is the file of another form, called pit. Pick the one for Match.").waitFor();
  await pick(page, "Match", file);
  await page.getByText("This is the same as version 1, so there is nothing to publish.").waitFor();
  await page.context().close();
});

test("a file made from an older version never overwrites a newer one unless somebody says so and sees what gets lost", async () => {
  const page = await here.admin(), other = await here.admin({ name: "Priya" }), { file } = await download(page, "Match");
  const hers = structuredClone(file.doc) as FormDoc, mine = structuredClone(file.doc) as FormDoc;
  hers.pages[0]!.items.push(counter("q_fouls0001", "Fouls"));
  mine.pages[0]!.items.push(counter("q_drops0001", "Drops"));
  await pick(page, "Match", { ...file, doc: mine }); // both look at the same time
  await button(page, "Publish version 2").waitFor();
  await pick(other, "Match", { ...file, doc: hers });
  await button(other, "Publish version 2").click();
  await other.getByText("Version 2 is live.").waitFor();
  await pick(other, "Match", { ...file, doc: mine }); // a file that was downloaded before that
  await other.getByText("Version 2 was published in between, by Priya.").waitFor();
  await button(other, "Go on with this file").waitFor();

  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 was published in between, by Priya. Load it and make your changes again.").waitFor();
  assert.equal(itemCalled((await designOf("match")).live.doc as FormDoc, "Drops"), undefined);
  await button(page, "Go on with this file").click();
  const standsAt = () => page.evaluate(() => document.activeElement!.textContent);
  assert.match((await standsAt())!, /^(Publish|Version 3 of) Match$/, "the keyboard has a place to stand");
  await button(page, "Publish version 3").waitFor();
  assert.deepEqual((await changes(page)).map(line => line.split(" | ").slice(0, 2)), [["Added", "Drops"], ["Retired", "Fouls"]]);
  await button(page, "Publish version 3").click();
  await page.getByText("Version 3 is live.").waitFor();
  assert.deepEqual((await designOf("match")).asked.find(q => q.label === "Fouls")!.until, 2);
  await page.context().close();
  await other.context().close();
});

test("an earlier version comes back in two steps: what it changes stands there first, and nothing is live before that", async () => {
  const page = await here.admin(), { file } = await download(page, "Match"), first = await designOf("match");
  itemCalled(file.doc as FormDoc, "Comments").label = "Notes";
  await pick(page, "Match", file);
  await choice(page, "Same question, Notes").click();
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();

  await button(page, "Other versions, Match").click();
  await page.locator("#forms .rows").getByText(/^Version 1, published today at .* by First start\./).waitFor();
  await button(page, "Go to version 1, Match").click();
  await page.getByRole("heading", { name: "Version 3 of Match" }).waitFor();
  await page.getByText("From version 1", { exact: true }).waitFor();
  assert.deepEqual((await changes(page)).map(line => line.split(" | ").slice(0, 2)), [["Renamed", "Notes is now Comments"]]);
  assert.equal((await designOf("match")).live.number, 2);
  await choice(page, "Same question, Comments").click();
  await button(page, "Publish version 3").click();
  await page.getByText("Version 3 is live.").waitFor();
  const { live } = await designOf("match");
  assert.deepEqual([live.number, live.hash, live.note], [3, first.live.hash, "Back to version 1"]);
  await page.context().close();
});

test("a form is taken off the phones after a question, its reports can still be had, and it can be put back", async () => {
  const page = await here.admin(), titles = () => page.locator("#forms h3").allTextContents();
  assert.equal(await button(page, "Take off the phones Look of the app").count(), 0);
  await button(page, "Take off the phones Pit").click();
  await page.getByText("Take Pit off the phones? Nobody can begin one any more. Its reports stay, and those").waitFor();
  await sayYes(page, "Take it off");
  await page.getByRole("heading", { name: "Not on the phones" }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll("#forms h3").length === 5);
  assert.deepEqual(await titles(), ["Match", "Ranking", "Look of the app", "Not on the phones", "Add a form"]);
  assert.ok(await button(page, "Pit as CSV").isVisible());
  await page.getByRole("textbox", { name: "Short name", exact: true }).fill("pit");
  await page.getByText("There is a form with this name already.").waitFor();
  await button(page, "Put on the phones, Pit").click();
  await page.getByRole("heading", { name: "Pit", exact: true }).waitFor(); // it comes with the next download of the forms
  assert.deepEqual(await titles(), ["Match", "Pit", "Ranking", "Look of the app", "Add a form"]);
  await page.context().close();
});

test("what phones bring back after a restored backup is offered: a newer version, and a form this server had forgotten", async () => {
  const { live } = await designOf("match"), mia = await here.scout("Mia");
  const giveBack = async (doc: FormDoc, design: string) => {
    const at = new Date().toISOString(), number = 2, hash = await hashOf(doc);
    const version = await sealed(here.db, { ...live, id: newId("v"), design, number, doc, hash, at, note: "Fouls are back", by: "Priya" });
    assert.equal((await mia("PUT", "/api/versions/" + version.id, { version })).aside, undefined);
  };
  await giveBack({ ...(live.doc as FormDoc), title: "Matches" }, live.design);
  await giveBack({ ...(live.doc as FormDoc), title: "Climb" }, "d_lost00000001");
  const page = await here.admin();
  await page.getByText("A phone has brought back a newer version than this one. It is under Other versions.").waitFor();
  await button(page, "Other versions, Match").click();
  await button(page, "Go to version 2, Match").click();
  await button(page, "Publish version 3").click();
  await page.getByText("Version 3 is live.").waitFor();
  assert.equal(((await designOf("match")).live.doc as FormDoc).title, "Matches");
  await page.waitForFunction(() => !document.querySelector("#forms")!.textContent!.includes("A phone has brought back"));
  await button(page, "Put on the phones, Climb").click();
  await page.getByRole("heading", { name: "Climb", exact: true }).waitFor();
  assert.equal((await designOf("climb")).live.number, 2);
  await page.context().close();
});

test("a file of the command line, which holds only the form, works as well, and so does the look", async () => {
  const page = await here.admin(), { doc } = (await download(page, "Look of the app")).file;
  await pick(page, "Look of the app", { ...doc, accent: "#336699" });
  await page.getByText("Changed", { exact: true }).waitFor();
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();
  assert.equal(((await designOf("look")).live.doc as { accent: string }).accent, "#336699");
  await page.context().close();
});

test("a new form gets a short name first, may begin as a copy, and then stands in the list", async () => {
  const page = await here.admin(), { file } = await download(page, "Match"), name = page.getByRole("textbox", { name: "Short name", exact: true });
  assert.ok(await page.getByLabel("Publish from a file, a new form").isDisabled());
  await name.fill("Pit");
  await page.getByText("There is a form with this name already.").waitFor();
  await name.fill("Practice match");
  (file.doc as FormDoc).title = "Practice match";
  await pick(page, "practice_match", file);
  await page.getByText("First version", { exact: true }).last().waitFor();
  await button(page, "Publish version 1").click();
  await page.getByRole("heading", { name: "Practice match", exact: true }).waitFor();
  const design = await designOf("practice_match");
  assert.deepEqual([design.live.number, design.live.doc.kind, design.asked.length], [1, "form", (await designOf("match")).asked.length]);
  await page.context().close();
});

test("everything typed for a publish stays when the server cannot be reached, and trying again finishes it once", async () => {
  const page = await here.admin(), { file } = await download(page, "Match");
  itemCalled(file.doc as FormDoc, "Driver rank").label = "Driver skill";
  await page.route("**/try", route => route.abort());
  await pick(page, "Match", file);
  await page.getByText("The server does not answer. Check the signal and try again.").waitFor();
  await page.unroute("**/try");
  await button(page, "Try again").click();
  assert.match((await page.evaluate(() => document.activeElement!.textContent))!, /^(Publish|Version 2 of) Match$/);
  await choice(page, "Same question, Driver skill").click();
  await page.getByRole("textbox", { name: "What did you change?" }).fill("Clearer words");

  await page.route("**/publish", async route => { // it arrives and is done, but the answer gets lost
    await route.fetch();
    await route.abort();
  }, { times: 1 });
  await button(page, "Publish version 2").click();
  await page.getByText("The server does not answer. Check the signal and try again.").first().waitFor();
  assert.equal(await page.getByRole("textbox", { name: "What did you change?" }).inputValue(), "Clearer words");
  await button(page, "Publish version 2").click();
  await page.getByText("Version 2 is live.").waitFor();
  const { versions } = await page.evaluate(() => fetch("/api/admin/designs/match").then(answer => answer.json())) as DesignFile;
  assert.deepEqual(versions.map(version => [version.number, version.note]), [[2, "Clearer words"], [1, "First version"]]);
  await page.context().close();
});
