// All versions of a form, the way back to each of them, and the draft as a file. Nothing here is ever live before somebody publishes.
// In real Chrome, against the real server. The changes are made without the panel, which has tests of its own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile, liveDesigns } from "../../src/server/db/designs.ts";
import { addEdits } from "../../src/server/db/drafts.ts";
import { publish } from "../../src/server/db/publish.ts";
import type { Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { fileText, type FormFile } from "../../src/shared/formfile.ts";
import { hashOf, newId } from "../../src/shared/text.ts";
import type { Doc, FormDoc, LookDoc } from "../../src/shared/types.ts";
import { counter, sealed } from "../help/app.ts";
import { resize } from "../help/measure.ts";
import { draftOn, faultsIn, lookNow, make, nextNews, onServer, openEditor, saved, until, type Draft } from "../help/screens/draft.ts";
import { publishNow } from "../help/screens/event.ts";
import { AUTO_ID, COMMENTS_ID, DRIVER_ID } from "../help/screens/scout.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const LAPTOP = { viewport: { width: 1280, height: 900 } }, BIG = "p_965c2df93dd6"; // the first page of the match form
const add = (label: string): Edit => ({ do: "add", value: counter("q_" + label.toLowerCase() + "_00", label), home: BIG, after: null });
const rename = (part: string, to: string): Edit => ({ do: "set", part, key: "label", to });
const labels = (doc: Doc) => itemsOf(doc as FormDoc).map(item => item.label);
const FIRST = ["Auto cycles", "Teleop cycles", "Broke down?", "Driver rank", "Defense rank", "Comments"];

const liveOf = async (slug: string) => (await liveDesigns(here.db)).find(design => design.slug === slug)!.live;
const priyaMakes = (...edits: Edit[]) => addEdits(here.db, "match", { edits: edits.map(edit => ({ ...edit, id: newId("e") })) }, "Priya");
/** Version 2 has another word for the comments and one more question. */
const second = () => publishNow(here, "match", (doc: FormDoc) => {
  itemsOf(doc).find(({ id }) => id === COMMENTS_ID)!.help = "Only what the numbers do not say";
  doc.pages[0]!.items.push(counter("q_fouls0001", "Fouls"));
  return doc;
});

async function editorOf(slug = "match"): Promise<{ page: Page; draft: Draft }> {
  const page = await here.admin(LAPTOP);
  return { page, draft: await openEditor(page, here.url, slug) };
}
const sheet = (page: Page) => page.getByRole("dialog");
async function openHistory(page: Page): Promise<void> {
  await button(page, "History").click();
  await sheet(page).waitFor();
}
const said = (page: Page, text: string) => page.locator(".said").getByText(text, { exact: true }).waitFor();
const DRAFT = " Nothing is live before you publish.";
async function shown(page: Page, draft: Draft): Promise<string[]> {
  await saved(page, draft);
  return labels((await draft.evaluate(({ doc }) => doc.value))!);
}

/* ---------- going back ---------- */

test("every version says what was changed, by whom and when, and the live one is marked", async () => {
  await second();
  await here.db.query("alter table app.design_versions disable trigger all; update app.design_versions set note = 'Fouls are back' where number = 2");
  const { page } = await editorOf();
  await openHistory(page);
  const lines = (await sheet(page).getByRole("listitem").allInnerTexts()).map(line => line.replace(/\s+/g, " ").trim());
  assert.match(lines[0]!, /^Version 2, live Fouls are back Sam, today at \d+:\d\d [AP]M$/);
  assert.match(lines[1]!, /^Version 1 First version As it came with the app, today at \d+:\d\d [AP]M Go back to version 1$/);
  assert.equal(await button(page, "Throw away all changes").count(), 0, "there are none");
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "detached" });
  await page.context().close();
});

test("an earlier version comes back into the editor in one step, and Undo takes it away again", async () => {
  await second();
  const { page, draft } = await editorOf(), before = await liveOf("match"), news = await nextNews(page);
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  assert.deepEqual(await news(), ["This is version 1 again." + DRAFT, false], "and a screen reader hears it, because the sheet is gone");
  assert.deepEqual(await shown(page, draft), FIRST);
  assert.equal((await liveOf("match")).id, before.id);
  await draft.evaluate(draft => { draft.undo(); });
  assert.deepEqual((await shown(page, draft)).toSorted(), [...FIRST, "Fouls"].toSorted());
  assert.equal(await draft.evaluate(({ canUndo }) => canUndo.value), false);
  await page.context().close();
});

test("after going back the note for the scouts says so, and never what the version before has said", async () => {
  await second();
  await here.db.query("alter table app.design_versions disable trigger all; update app.design_versions set note = 'Fouls are back' where number = 2");
  const { page } = await editorOf(), box = page.getByRole("textbox", { name: "What did you change?" });
  const noteNow = async () => { // what stands in the box, or in pale letters behind it
    await button(page, "Publish").click();
    const words = await box.inputValue() || "pale: " + (await box.getAttribute("placeholder"));
    await button(page, "Keep editing").click();
    await sheet(page).waitFor({ state: "detached" });
    return words;
  };
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await said(page, "This is version 1 again." + DRAFT);
  await page.getByRole("link", { name: "Pit", exact: true }).click(); // a look at another form changes nothing about it
  await page.waitForFunction(() => document.title.startsWith("Edit Pit"));
  await page.getByRole("link", { name: /^Match( not published)?$/ }).click();
  await page.waitForFunction(() => document.title.startsWith("Edit Match"));
  assert.equal(await noteNow(), "Version 1 is back.");
  await button(page, "Undo").click();
  await make(await draftOn(page), rename(AUTO_ID, "Auto fuel"));
  assert.equal(await noteNow(), "pale: Auto cycles is now Auto fuel.", "somebody has thought again");

  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await sayYes(page, "Go back to version 1");
  await said(page, "This is version 1 again." + DRAFT);
  await button(page, "Publish").click();
  assert.equal(await sheet(page).getByText("They still read").count(), 0, "the box does not begin with what stands there now");
  await button(page, "Publish version 3").click();
  await said(page, "Version 3 is live.");
  assert.equal((await liveOf("match")).note, "Version 1 is back.");
  await page.context().close();
});

test("what is not published goes only after a question, and that says how much of it is the work of somebody else", async () => {
  await second();
  await priyaMakes(add("Climbs"), rename("q_climbs_00", "Climbs in the end"), { do: "remove", part: "q_fouls0001" });
  const { page, draft } = await editorOf();
  await make(draft, { do: "set", part: AUTO_ID, key: "help", to: "Only what went in" });
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await sheet(page).getByText("3 changes that are not published will go, 2 of them by Priya.").waitFor();
  await button(page, "Keep them").click();
  await button(page, "Throw away all changes").click();
  await sheet(page).getByText("3 changes that are not published will go, 2 of them by Priya.").waitFor();
  assert.ok((await shown(page, draft)).includes("Climbs in the end"));
  await sayYes(page, "Throw them away");
  await said(page, "All changes are gone.");
  assert.deepEqual((await shown(page, draft)).toSorted(), [...FIRST, "Fouls"].toSorted());
  assert.equal((await liveOf("match")).number, 2);

  await priyaMakes(add("Climbs"));
  await openHistory(page);
  await button(page, "Throw away all changes").click();
  await sheet(page).getByText("1 change that is not published will go, and it is by Priya.").waitFor();
  await button(page, "Keep it").click();
  await page.context().close();
});

test("what the server has not confirmed yet is in the question too, before an earlier version or a file takes its place", async () => {
  await second();
  const { page, draft } = await editorOf(), other = { ...(await liveOf("match")).doc, title: "Matches of another team" };
  await page.route("**/edits", () => {}); // a slow line: the change is on its way, and no answer comes
  await make(draft, add("Climbs"));
  await openHistory(page);
  for (const ask of [
    () => openFile(page, other), () => button(page, "Go back to version 1").click(), () => button(page, "Throw away all changes").click(),
  ]) {
    await ask();
    await sheet(page).getByText("1 change that is not published will go.").waitFor();
    await button(page, "Keep it").click();
  }
  assert.equal((await save(page)).name, "match-draft.json", "a file with the change in it is not version 2");
  assert.deepEqual(await draft.evaluate(({ waiting, canUndo }) => [waiting.value.length, canUndo.value]), [1, true]);
  await page.context().close();
});

test("what changes between the answer to the question and that of the server stays, because nobody has read that it would go", async () => {
  await second();
  const { page, draft } = await editorOf(), slow = Promise.withResolvers<void>();
  await make(draft, add("Climbs"));
  await saved(page, draft);
  await page.route("**/designs/match?version=*", async route => { await slow.promise; await route.continue(); });
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await sheet(page).getByText("1 change that is not published will go.").waitFor();
  await sayYes(page, "Go back to version 1");
  await button(page, "One moment").waitFor();
  await priyaMakes(add("Drops"));
  await lookNow(page);
  await page.waitForFunction(({ doc }) => JSON.stringify(doc.value).includes("Drops"), draft);
  await page.locator(".state").getByText("2 changes saved, not published. Priya is working on it too.").waitFor(); // the page shows her change
  assert.equal(await sheet(page).locator(".confirm p").first().innerText(), "1 change that is not published will go.", "hers does not");
  slow.resolve();
  await said(page, "This is version 1 again, with what was changed just now." + DRAFT);
  assert.deepEqual((await shown(page, draft)).toSorted(), ["Drops", ...FIRST].toSorted());
  await page.context().close();
});

for (const isInOrder of [true, false])
  test("of two versions the one that was asked for last comes back, and its answer is the " + (isInOrder ? "second" : "first") + " one", async () => {
    await second();
    await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
    const { page, draft } = await editorOf(), { versions } = (await designFile(here.db, "match"))!;
    const gates = new Map(versions.map(({ id }) => [id, Promise.withResolvers<void>()])), answer = (number: number) => {
      const { id } = versions.find(version => version.number === number)!, isThere = page.waitForResponse("**/designs/match?version=" + id);
      gates.get(id)!.resolve();
      return isThere;
    };
    await page.route("**/designs/match?version=*", async route => {
      await gates.get(new URL(route.request().url()).searchParams.get("version")!)!.promise;
      await route.continue();
    });
    await make(draft, add("Climbs"));
    await openHistory(page);
    for (const back of ["Go back to version 1", "Go back to version 2"]) { // the first one was a mistake
      await button(page, back).click();
      await sayYes(page, back);
      await button(page, back).waitFor({ state: "detached" });
    }
    if (isInOrder) {
      await answer(1);
      await button(page, "Go back to version 1").waitFor(); // nobody waits for it any more
      assert.ok(await page.evaluate(() => document.activeElement!.closest(".confirm")), "the keyboard stays at the other question");
      assert.ok((await shown(page, draft)).includes("Climbs"), "and nothing has changed");
      await priyaMakes(rename("q_climbs_00", "Climbs in the end")); // that goes together with the question
      await lookNow(page);
      await page.waitForFunction(({ doc }) => JSON.stringify(doc.value).includes("in the end"), draft);
    }
    await answer(2);
    await said(page, "This is version 2 again." + DRAFT);
    if (!isInOrder) await answer(1);
    await priyaMakes(add("Drops")); // what comes after all of these answers
    await lookNow(page);
    await page.waitForFunction(({ doc }) => JSON.stringify(doc.value).includes("Drops"), draft);
    assert.deepEqual((await shown(page, draft)).toSorted(), ["Drops", "Fouls", ...FIRST].toSorted());
    await page.context().close();
  });

test("whoever goes on editing before the server has answered does not want the earlier version or the file any more", async () => {
  await second();
  const { page, draft } = await editorOf(), { doc } = await liveOf("match"), slow = Promise.withResolvers<void>();
  let answers = 0;
  page.on("requestfinished", request => { if (request.url().includes("?version=")) answers++; });
  await page.route("**/designs/match?version=*", async route => { await slow.promise; await route.continue(); });
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await button(page, "One moment").waitFor(); // the one that was pressed says so
  await sheet(page).getByText("Open a file").waitFor();
  await button(page, "Keep editing").click();
  await sheet(page).waitFor({ state: "detached" });
  await openHistory(page);
  await openFile(page, { slug: "match", base: "v_another_server", doc: { ...doc, title: "Matches of another team" } });
  await sheet(page).getByText("One moment").waitFor();
  await button(page, "Keep editing").click();
  slow.resolve();
  await until(async () => answers === 2, "both answers");
  await priyaMakes(add("Drops")); // what comes after them
  await lookNow(page);
  await page.waitForFunction(({ doc }) => JSON.stringify(doc.value).includes("Drops"), draft);
  assert.deepEqual((await shown(page, draft)).toSorted(), ["Drops", "Fouls", ...FIRST].toSorted());
  assert.equal(((await draft.evaluate(({ doc }) => doc.value)) as FormDoc).title, "Match");
  await page.context().close();
});

test("without signal all changes can be thrown away and a file made from the live version comes in, because that one is on this device", async () => {
  const { page, draft } = await editorOf(), { id, doc } = await liveOf("match");
  await make(draft, add("Climbs"));
  await saved(page, draft);
  await page.route("**/api/**", route => route.abort());
  await openHistory(page);
  await button(page, "Throw away all changes").click();
  await sheet(page).getByText("1 change that is not published will go.").waitFor();
  await sayYes(page, "Throw it away");
  await said(page, "All changes are gone.");
  await openHistory(page);
  await openFile(page, { slug: "match", base: id, doc: { ...doc, title: "Matches" } });
  await said(page, "The file is in the editor." + DRAFT);
  await page.unroute("**/api/**");
  await lookNow(page);
  assert.deepEqual(await shown(page, draft), FIRST);
  const there = (await onServer(here)).doc as FormDoc;
  assert.deepEqual([there.title, labels(there)], ["Matches", FIRST]);
  await page.context().close();
});

test("a version that a phone has brought back is newer than the live one, so nobody goes back to it", async () => {
  const live = await liveOf("match"), mia = await here.scout("Mia"), doc: FormDoc = { ...(live.doc as FormDoc), title: "Matches" };
  const version = await sealed(here.db, { ...live, id: newId("v"), number: 2, doc, hash: await hashOf(doc), at: new Date().toISOString(), note: "Clearer", by: "Priya" });
  const { page, draft } = await editorOf();
  await saved(page, draft);
  assert.equal((await mia("PUT", "/api/versions/" + version.id, { version })).aside, undefined); // the editor is open already
  await openHistory(page);
  await button(page, "Go to version 2").click();
  await said(page, "This is version 2 again." + DRAFT);
  assert.equal(((await draft.evaluate(({ doc }) => doc.value)) as FormDoc).title, "Matches");
  await page.context().close();
});

test("a version from a day when a clock was ahead is still an earlier one", async () => {
  await second();
  await here.db.query("alter table app.design_versions disable trigger all; update app.design_versions set at = now() + interval '5 hours' where number = 2");
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
  const { page } = await editorOf();
  await openHistory(page);
  await button(page, "Go back to version 2").waitFor();
  await page.context().close();
});

test("without signal nothing happens to the draft, and the sheet says why", async () => {
  await second();
  const { page, draft } = await editorOf();
  await saved(page, draft);
  await page.route("**/api/**", route => route.abort());
  await openHistory(page);
  await button(page, "Go back to version 1").click();
  await sheet(page).getByText("The server does not answer. Check the signal and try again.").waitFor();
  assert.equal(await draft.evaluate(({ canUndo }) => canUndo.value), false);
  await page.context().close();
});

/* ---------- files ---------- */

/** The draft as an admin saves it. */
async function save(page: Page): Promise<{ name: string; file: FormFile }> {
  const [coming] = await Promise.all([page.waitForEvent("download"), button(page, "Save as a file").click()]);
  return { name: coming.suggestedFilename(), file: JSON.parse(readFileSync(await coming.path(), "utf8")) };
}
async function openFile(page: Page, content: unknown): Promise<void> {
  const text = typeof content === "string" ? content : JSON.stringify(content);
  await page.getByLabel("Open a file").setInputFiles({ name: "form.json", mimeType: "application/json", buffer: Buffer.from(text) });
}

test("the draft is saved as a file, and of a file only what was changed in it comes in", async () => {
  const { page, draft } = await editorOf(), first = await liveOf("match");
  await openHistory(page);
  const { name, file } = await save(page);
  assert.equal(name, "match-version-1.json");
  assert.deepEqual(file, { slug: "match", base: first.id, doc: first.doc });

  await second(); // somebody publishes while the file is changed somewhere else, and somebody else goes on with the draft
  await priyaMakes(add("Climbs"));
  await lookNow(page);
  await page.waitForFunction(({ file, doc }) => file.value!.versions.length === 2 && JSON.stringify(doc.value).includes("Climbs"), draft);
  itemsOf(file.doc as FormDoc).find(({ id }) => id === AUTO_ID)!.label = "Auto fuel";
  await openFile(page, file);
  await said(page, "The file is in the editor." + DRAFT);
  assert.deepEqual((await shown(page, draft)).toSorted(), ["Auto fuel", ...FIRST.slice(1), "Fouls", "Climbs"].toSorted());
  assert.equal((await liveOf("match")).number, 2);

  await openHistory(page);
  const saving = await save(page);
  assert.equal(saving.name, "match-draft.json");
  assert.deepEqual(labels(saving.file.doc), await shown(page, draft));
  await page.context().close();
});

test("a new question is afterwards as it is in the file, whatever has become of it since", async () => {
  const { page, draft } = await editorOf();
  await make(draft, add("Fouls"), rename(AUTO_ID, "Auto fuel"));
  await openHistory(page);
  const { file } = await save(page);
  await button(page, "Keep editing").click();
  await make(draft, rename("q_fouls_00", "Something else"), { do: "set", part: "q_fouls_00", key: "help", to: "Wrong" }, rename(AUTO_ID, "Something else"), add("Drops"));
  await openHistory(page);
  await openFile(page, file);
  await said(page, "The file is in the editor." + DRAFT);
  assert.deepEqual(await shown(page, draft), ["Fouls", "Drops", "Auto fuel", ...FIRST.slice(1)]);
  assert.equal(itemsOf((await onServer(here)).doc as FormDoc)[0]!.help, undefined);
  await page.context().close();
});

test("what a file changes about something that is gone by now is named, and nobody says that it came in", async () => {
  const { base, doc } = (await designFile(here.db, "match"))!, form = structuredClone(doc) as FormDoc;
  itemsOf(form).find(({ id }) => id === DRIVER_ID)!.label = "Driver skill";
  const about = (doc: FormDoc) => fileText({ slug: "match", base, doc });
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[1]!.items = doc.pages[1]!.items.filter(({ id }) => id !== DRIVER_ID); return doc; });
  const { page, draft } = await editorOf();
  await openHistory(page);
  await openFile(page, about(form));
  await sheet(page).getByText("Nothing came in. The file is only about Driver skill, and that is not here any more.").waitFor();
  assert.equal(await draft.evaluate(({ canUndo }) => canUndo.value), false);
  itemsOf(form)[0]!.label = "Auto fuel";
  await openFile(page, about(form));
  await said(page, "The file is in the editor, except what it says about Driver skill. That is not here any more." + DRAFT);
  assert.deepEqual((await shown(page, draft))[0], "Auto fuel");
  await page.context().close();
});

test("a file from another server takes the place of everything, so it asks first when something is not published", async () => {
  const { page, draft } = await editorOf(), { doc } = await liveOf("match");
  const other = { ...(doc as FormDoc), title: "Matches of another team" };
  const slow = Promise.withResolvers<void>();
  await page.route("**/designs/match?version=*", async route => { await slow.promise; await route.continue(); });
  await make(draft, add("Fouls"));
  await openHistory(page);
  await openFile(page, { slug: "match", base: "v_another_server", doc: other });
  await sheet(page).getByText("One moment").waitFor(); // it asks the server for the version that the file was made from
  slow.resolve();
  await sheet(page).getByText("1 change that is not published will go.").waitFor();
  await button(page, "Keep it").click();
  await until(() => page.getByLabel("Open a file").evaluate(box => box === document.activeElement), "the keyboard where the question came from");
  assert.ok((await shown(page, draft)).includes("Fouls"));
  await openFile(page, other); // the file of the command line holds only the form
  await sheet(page).getByText("1 change that is not published will go.").waitFor();
  await sayYes(page, "Open the file");
  await said(page, "The file is in the editor." + DRAFT);
  assert.deepEqual(await shown(page, draft), FIRST);
  assert.equal(((await onServer(here)).doc as FormDoc).title, "Matches of another team");
  await page.context().close();
});

test("when everything is published while it is asked what a file takes the place of, the question says that nothing gets lost", async () => {
  const { page, draft } = await editorOf(), { doc } = await liveOf("match"), other = { ...(doc as FormDoc), title: "Matches of another team" };
  await make(draft, add("Fouls"));
  await saved(page, draft);
  await openHistory(page);
  await openFile(page, other);
  await sheet(page).getByText("1 change that is not published will go.").waitFor();
  const { base } = (await designFile(here.db, "match"))!, { doc: all, edits } = await onServer(here);
  await publish(here.db, "match", { doc: all, base, same: [], note: "", edits: edits.map(({ id }) => id) }, "Priya");
  await lookNow(page);
  await sheet(page).getByText("What stands here is published by now, so nothing gets lost.").waitFor();
  await sayYes(page, "Open the file");
  await said(page, "The file is in the editor." + DRAFT);
  assert.deepEqual(await shown(page, draft), FIRST);
  await page.context().close();
});

test("a look is saved and opened in the same way", async () => {
  const { page, draft } = await editorOf("look");
  await openHistory(page);
  const { name, file } = await save(page);
  assert.equal(name, "look-version-1.json");
  await openFile(page, { ...file, doc: { ...file.doc, accent: "#336699" } });
  await said(page, "The file is in the editor." + DRAFT);
  assert.equal(((await draft.evaluate(({ doc }) => doc.value)) as LookDoc).accent, "#336699");
  await page.context().close();
});

test("a wrong file changes nothing and says what is wrong with it", async () => {
  const { page, draft } = await editorOf(), { doc, id } = await liveOf("match"), pit = (await liveOf("pit")).doc, team = (await liveOf("team")).doc;
  await saved(page, draft);
  await openHistory(page);
  for (const [content, words] of [
    ["{ broken", "This file is damaged or is not a form."],
    [{ name: "scouting", version: "1" }, "This is not a form, a result screen or a look."],
    [{ ...doc, pages: [{ id: "p_1", title: "Match", items: [{ id: "q_1", type: "counter" }] }] }, "This part of the file is missing, wrong or unknown: pages 1, items 1, label."],
    [{ ...doc, pages: [{ id: "p_1", title: "Match", items: [{ id: "q_tank_test", type: "slider", label: "Fuel in the tank", width: "full", set: {} }] }] }, "Fuel in the tank has the type slider, which this app does not know."],
    [team, "This is the file of a result screen, and here is a form."],
    [{ slug: "pit", base: "v_1", doc: pit }, "This is the file of another form, called pit."],
    [{ slug: "match", base: id, doc }, "Nothing in this file is different from the version it was made from."],
    [doc, "Nothing in this file is different from what is here."],
  ] as const) {
    await openFile(page, content);
    await sheet(page).getByText(words).waitFor();
  }
  assert.deepEqual(await draft.evaluate(({ canUndo, waiting }) => [canUndo.value, waiting.value.length]), [false, 0]);
  await page.context().close();
});

test("a form that only phones still have is downloaded under Safety, opened here and published, and its reports count again", async () => {
  const live = await liveOf("match"), mia = await here.scout("Mia"), doc = structuredClone(live.doc) as FormDoc;
  doc.pages[0]!.items.push({ ...counter("q_climb00001", "Climbs"), column: "climbs" });
  const gone = { ...live, id: newId("v"), design: "d_gone00000001", number: 7, doc, hash: await hashOf(doc), by: "Priya", seal: "0".repeat(64) }; // of a server that is lost
  assert.match((await mia("PUT", "/api/versions/" + gone.id, { version: gone })).aside, /This server has not published version/);

  const page = await here.admin(LAPTOP), safety = page.locator("#safety");
  await safety.getByText("Open that form under Forms and screens, or add one that is still empty.").waitFor();
  const [coming] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Download it as it was sent/ }).click()]);
  const upload = readFileSync(await coming.path(), "utf8");
  await page.getByRole("link", { name: "Edit Match", exact: true }).click();
  await openHistory(page);
  await openFile(page, upload);
  await said(page, "The file is in the editor." + DRAFT);
  await button(page, "Publish").click();
  await button(page, "Publish version 2").click();
  await page.locator(".said").getByText("Version 2 is live.").waitFor();
  await page.goBack();
  await safety.getByText("None. The server could take everything as it was sent.").waitFor();
  const [known] = await here.db.query("select design from app.design_versions where id = $1", [gone.id]);
  assert.equal(known!.design, live.design, "reports on the lost version belong to this form now");
  await page.context().close();
});

/* ---------- a form without versions, and how it looks ---------- */

test("the sheet is big enough and readable from 360 px on, with a question open, and for a form that has no version yet", async () => {
  await second();
  await priyaMakes(add("Climbs"));
  const { page, draft } = await editorOf();
  await saved(page, draft);
  await openHistory(page);
  await button(page, "Throw away all changes").click();
  const measure = async () => {
    for (const [width, height, letters] of [[360, 640, "100%"], [390, 844, "200%"], [1280, 800, "100%"]] as const) {
      await resize(page, width, height, letters);
      assert.deepEqual(await faultsIn(page, "dialog"), [], width + " " + letters);
    }
  };
  await measure();
  const { slug } = await page.evaluate(() => fetch("/api/admin/designs", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ doc: { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb001", title: "Climb", items: [] }] } }),
  }).then(answer => answer.json())) as { slug: string };
  const empty = await openEditor(page, here.url, slug);
  await openHistory(page);
  await sheet(page).getByText("There is no version yet. The first one comes when you publish.").waitFor();
  await measure();
  const file = { ...(await liveOf("match")).doc, title: "Climb" };
  await openFile(page, file);
  await sheet(page).getByText("What stands here was never published, and it will go.").waitFor();
  await sayYes(page, "Open the file");
  await said(page, "The file is in the editor." + DRAFT);
  assert.deepEqual(await shown(page, empty), labels(file));
  await page.context().close();
});
