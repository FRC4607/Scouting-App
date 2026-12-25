// The forms, the result screens and the look on the Setup screen: what is live, the way into the editor, and how a new one begins.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile, liveDesigns } from "../../src/server/db/designs.ts";
import { itemsOf } from "../../src/shared/form.ts";
import { hashOf, newId } from "../../src/shared/text.ts";
import type { Doc, FormDoc, PageDoc } from "../../src/shared/types.ts";
import { counter, sealed } from "../help/app.ts";
import { draftOn, make, onServer, openEditor, saved, storedOn, until } from "../help/screens/draft.ts";
import { publishNow } from "../help/screens/event.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

/** The line of one form or screen, by its title. */
const line = (page: Page, title: string) => page.locator("#forms li", { has: page.getByRole("heading", { name: title, exact: true }) });
const titles = (page: Page) => page.locator("#forms h4").allTextContents();
const isLive = async (slug: string) => (await liveDesigns(here.db)).some(design => design.slug === slug);
const lookAgain = (page: Page) => page.evaluate(() => { dispatchEvent(new Event("online")); });
/** The answers in the card for a new one. */
const add = {
  copyOf: (page: Page, title: string) => page.getByLabel("Begin with").selectOption({ label: "A copy of " + title }),
  title: (page: Page, title: string) => page.getByRole("textbox", { name: "Title" }).fill(title),
  now: async (page: Page) => {
    await button(page, "Add it").click();
    await page.waitForURL("**/edit/**");
    return page.url().split("/").at(-1)!;
  },
};

test("every form, every result screen and the look say what is live, who published it and when, and what is not published", async () => {
  await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
  const page = await here.admin();
  assert.deepEqual(await page.locator("#forms h3").allTextContents(), ["Forms", "Result screens", "Look", "Add"]);
  assert.deepEqual(await titles(page), ["Matches", "Pit", "Ranking", "Teams", "Event board", "Team page"]);
  await line(page, "Matches").getByText(/^Version 2 by Sam, today at \d+:\d\d [AP]M$/).waitFor();
  assert.equal(await page.locator("#forms").getByText("not published").count(), 0);
  assert.equal(await page.getByRole("link", { name: "Print sheets, Pit" }).getAttribute("href"), "/print/pit");
  assert.equal(await page.getByRole("link", { name: /^Print sheets/ }).count(), 3, "nobody prints a result screen or a look");
  assert.equal(await button(page, "Take off the phones Look").count(), 0);

  await page.getByRole("link", { name: "Edit Pit" }).click();
  const draft = await draftOn(page);
  await page.waitForFunction(({ doc }) => doc.value, draft);
  await make(draft, { do: "set", part: "", key: "title", to: "Pits" }, { do: "set", part: itemsOf((await onServer(here, "pit")).doc as FormDoc)[0]!.id, key: "help", to: "Ask them" });
  await saved(page, draft);
  await page.goBack();
  await line(page, "Pit").getByText("2 changes are not published.").waitFor();
  await page.context().close();
});

test("what was changed without signal goes out when Setup is open, whichever form it belongs to", async () => {
  const page = await here.admin(), editor = await page.context().newPage();
  for (const slug of ["match", "pit"]) {
    const draft = await openEditor(editor, here.url, slug);
    await editor.route("**/edits", route => route.abort());
    await make(draft, { do: "set", part: "", key: "title", to: "Changed" });
    await until(async () => (await storedOn(editor, slug)).length === 1, "the change in the storage");
    await editor.unroute("**/edits");
    await editor.goto(here.url + "/health"); // the app is gone, before it has tried again
  }
  await lookAgain(page);
  for (const title of ["Match", "Pit"]) await line(page, title).getByText("1 change is not published.").waitFor();
  assert.deepEqual([await storedOn(page), await storedOn(page, "pit")], [[], []]);
  await page.context().close();
});

/* ---------- on the phones, or not ---------- */

test("a form is taken off the phones after a question, its reports can still be had, and it can be put back", async () => {
  const page = await here.admin();
  await button(page, "Take off the phones Pit").click();
  await page.getByText("Take Pit off the phones? Nobody can begin one any more. Its reports stay, and those that are still on a phone are accepted.").waitFor();
  await sayYes(page, "Take it off");
  await line(page, "Pit").getByText("Not on the phones. Its reports stay.").waitFor();
  assert.equal(await isLive("pit"), false);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Pit", "the keyboard has a place to stand");
  assert.ok(await button(page, "Pit as CSV").isVisible());
  assert.equal(await page.getByRole("link", { name: "Print sheets, Pit" }).count(), 0);
  await button(page, "Put on the phones, Pit").click();
  await button(page, "Take off the phones Pit").waitFor();
  assert.equal(await isLive("pit"), true);

  await button(page, "Take off the phones Event board").click();
  await page.getByText("Take Event board off the phones? Nobody can open it any more. All reports stay.").waitFor();
  await page.context().close();
});

test("without signal nothing changes, and the reason stands beside the button", async () => {
  const page = await here.admin();
  await button(page, "Take off the phones Pit").click();
  await sayYes(page, "Take it off");
  await button(page, "Put on the phones, Pit").waitFor();
  await page.route("**/api/**", route => route.abort());
  await button(page, "Put on the phones, Pit").click();
  await line(page, "Pit").getByText("The server does not answer. Check the signal and try again.").waitFor();
  await page.context().close();
});

test("what phones bring back after a restored backup is said: a newer version, and a form this server had forgotten", async () => {
  const { live } = (await liveDesigns(here.db)).find(design => design.slug === "match")!, mia = await here.scout("Mia");
  const giveBack = async (doc: Doc, design: string) => {
    const version = { ...live, id: newId("v"), design, number: 2, doc, hash: await hashOf(doc), at: new Date().toISOString(), note: "Fouls are back", by: "Priya" };
    assert.equal((await mia("PUT", "/api/versions/" + version.id, { version: await sealed(here.db, version) })).aside, undefined);
  };
  await giveBack({ ...(live.doc as FormDoc), title: "Matches" }, live.design);
  const lost: FormDoc = { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb001", title: "Climb", items: [counter("q_climb001", "Climbs")] }] };
  await giveBack(lost, "d_lost00000001");
  const page = await here.admin();
  await line(page, "Match").getByText("A phone has brought back a newer version. It stands in the editor, under History.").waitFor();
  await line(page, "Climb").getByText("A phone has brought it back after a backup was put back").waitFor();
  assert.equal(await isLive("climb"), false);
  await button(page, "Put on the phones, Climb").click();
  await line(page, "Climb").getByText(/^Version 2 by Priya/).waitFor();
  assert.equal(await isLive("climb"), true);
  await page.context().close();
});

/* ---------- a new one ---------- */

test("an empty form asks what a report is about, opens in the editor, and can be thrown away until it is published", async () => {
  const page = await here.admin();
  await button(page, "Add it").click();
  await page.getByText("Say first what one report is about.").waitFor();
  await button(page, "One team in the pits, One report is about").click();
  await button(page, "Add it").click();
  await page.getByText("Give it a title.").waitFor();
  await add.title(page, "2027 Pit");
  const slug = await add.now(page), { doc } = await onServer(here, slug);
  assert.deepEqual([slug, (doc as FormDoc).title, (doc as FormDoc).about, (doc as FormDoc).pages.map(({ title, items }) => [title, items.length])], ["pit_2", "2027 Pit", "team", [["2027 Pit", 0]]]);
  assert.equal(await isLive(slug), false);

  await page.goBack();
  await line(page, "2027 Pit").getByText("Never published, so no phone has it").waitFor();
  assert.equal(await button(page, "2027 Pit as CSV").count(), 0);
  assert.doesNotMatch(await page.locator("#tables").innerText(), /pit_2_reports/, "there is no such table yet");
  await button(page, "Throw away 2027 Pit").click();
  await page.getByText("Throw 2027 Pit away? It was never published, so no report gets lost. But nobody can bring it back.").waitFor();
  await sayYes(page, "Throw it away");
  await line(page, "2027 Pit").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Forms");
  assert.equal(await designFile(here.db, slug), null);
  await page.context().close();
});

test("a copy of a form has all of its questions and none of its ids, also with what is not published yet", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url, "pit");
  await make(draft, { do: "set", part: itemsOf((await onServer(here, "pit")).doc as FormDoc)[0]!.id, key: "label", to: "Not published yet" });
  await saved(page, draft);
  await page.goBack();
  await add.copyOf(page, "Pit");
  assert.equal(await button(page, "One team in the pits, One report is about").count(), 0, "the copy is about the same");
  await add.title(page, "Pit 2027");
  const slug = await add.now(page);
  const parts = (doc: Doc) => { // pages, questions and options
    const { pages } = doc as FormDoc, items = pages.flatMap(one => one.items);
    return [...pages.map(one => ({ id: one.id, words: one.title })), ...items.map(one => ({ id: one.id, words: one.label })), ...items.flatMap(one => one.options ?? []).map(one => ({ id: one.id, words: one.label }))];
  };
  const [original, copy] = [parts((await onServer(here, "pit")).doc), parts((await onServer(here, slug)).doc)];
  assert.deepEqual(copy.map(({ words }) => words), original.map(({ words }) => words));
  assert.ok(["Not published yet", "LabVIEW"].every(wanted => copy.some(({ words }) => words === wanted)));
  assert.deepEqual(copy.filter(({ id }) => original.some(one => one.id === id)), []);
  assert.equal(new Set(copy.map(({ id }) => id)).size, copy.length);
  assert.equal(((await onServer(here, slug)).doc as FormDoc).title, "Pit 2027");
  await page.context().close();
});

test("a result screen asks what it shows, and a copy goes on showing the same questions", async () => {
  const page = await here.admin();
  await button(page, "Result screen, What it is").click();
  await button(page, "Add it").click();
  await page.getByText("Say first what it shows.").waitFor();
  await button(page, "All teams, It shows").click();
  await add.title(page, "Drivers");
  const empty = (await onServer(here, await add.now(page))).doc as PageDoc;
  assert.deepEqual([empty.kind, empty.title, empty.about, empty.items], ["page", "Drivers", "event", []]);

  await page.goBack();
  await button(page, "Result screen, What it is").click();
  await add.copyOf(page, "Team page");
  await add.title(page, "Team page for the pits");
  const copy = (await onServer(here, await add.now(page))).doc as PageDoc, original = (await onServer(here, "team")).doc as PageDoc;
  assert.deepEqual(copy.items.map(({ type, set }) => [type, set]), original.items.map(({ type, set }) => [type, set]));
  assert.deepEqual(copy.items.filter(({ id }) => original.items.some(one => one.id === id)), []);
  assert.equal(copy.about, "team");
  await page.context().close();
});

test("a second tap adds nothing twice, and when the answer gets lost, the new form is in the list", async () => {
  const page = await here.admin();
  await button(page, "A whole match, One report is about").click();
  await add.title(page, "Fouls");
  await page.route("**/api/admin/designs", async route => { await route.fetch(); await route.abort(); });
  await button(page, "Add it").dblclick();
  await page.locator("#forms").getByText("The server does not answer. Check the signal and try again.").waitFor();
  await line(page, "Fouls").waitFor();
  assert.deepEqual((await titles(page)).filter(title => title === "Fouls"), ["Fouls"]);
  assert.equal(await page.getByRole("textbox", { name: "Title" }).inputValue(), "Fouls", "what was typed stays");
  await page.context().close();
});
