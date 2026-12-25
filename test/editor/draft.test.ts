// The draft behind the editor: no change may ever get lost, whatever happens to the signal, the page, the server or another admin.
// In real Chrome, against the real server. The changes are made without the panel, which has tests of its own.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile } from "../../src/server/db/designs.ts";
import { publish } from "../../src/server/db/publish.ts";
import { editsTo, type Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import type { Doc, FormDoc } from "../../src/shared/types.ts";
import { counter } from "../help/app.ts";
import { draftOn, lookNow, make, onServer, openEditor, saved, storedOn, until, type Draft } from "../help/screens/draft.ts";
import { publishNow } from "../help/screens/event.ts";
import { AUTO_ID, DRIVER_ID, TELEOP_ID } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const BIG = "p_965c2df93dd6", FINISH = "p_1132357aff3e"; // the pages of the match form
const add = (label: string, home = BIG): Edit => ({ do: "add", value: counter("q_" + label.toLowerCase() + "_00", label), home, after: null });
const rename = (part: string, to: string): Edit => ({ do: "set", part, key: "label", to });
const openFile = (version?: string) => designFile(here.db, "match", version);
const labels = (doc: Doc | null) => itemsOf(doc as FormDoc).map(item => item.label);
const shown = async (draft: Draft) => labels(await draft.evaluate(({ doc }) => doc.value));
const onTheServer = async () => labels((await onServer(here)).doc);
const arrives = (...wanted: string[]) => until(async () => { const all = await onTheServer(); return wanted.every(label => all.includes(label)); }, wanted + " on the server");

/** For all windows of this admin. The page itself still loads, as it does from the phone. */
const loseSignal = (page: Page) => page.context().route("**/api/**", route => route.abort());
const findSignal = (page: Page) => page.context().unroute("**/api/**");
/** The server takes every change, and nobody hears of it. */
const loseAnswers = (page: Page) => page.route("**/edits", async route => { await route.fetch(); await route.abort(); });

/* ---------- no signal ---------- */

test("what was changed without signal lies on this device: it is there when the editor is opened again, and is sent when there is signal", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await loseSignal(page);
  await make(draft, add("Fouls"));
  await make(draft, rename(AUTO_ID, "Auto fuel"));
  await until(async () => (await storedOn(page)).length === 2, "both changes in the storage");
  await page.close();

  const again = await page.context().newPage();
  await again.goto(here.url + "/edit/match");
  const next = await draftOn(again);
  await again.waitForFunction(({ trouble, waiting }) => trouble.value && waiting.value.length === 2, next);
  await findSignal(again);
  await lookNow(again);
  await again.waitForFunction(({ doc }) => doc.value, next);
  assert.deepEqual((await shown(next)).slice(0, 2), ["Fouls", "Auto fuel"], "nothing flickers while they are sent");
  await arrives("Fouls", "Auto fuel");
  await saved(again, next);
  await until(async () => !(await storedOn(again)).length, "an empty drawer");
  await again.context().close();
});

test("whoever leaves the editor without signal has nothing more to do: it goes on trying behind all other screens", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await loseSignal(page);
  await make(draft, add("Fouls"));
  await page.evaluate(() => { history.pushState(null, "", "/mine"); dispatchEvent(new PopStateEvent("popstate")); });
  await page.getByRole("heading", { name: "My reports" }).waitFor();
  await findSignal(page);
  await arrives("Fouls");
  await page.context().close();
});

test("two windows of one admin take nothing away from each other, and what a closed one has left behind is sent by the other", async () => {
  const one = await here.admin(), first = await openEditor(one, here.url), two = await one.context().newPage(), second = await openEditor(two, here.url);
  await loseSignal(one);
  await make(first, add("One"));
  await make(second, add("Two"));
  await until(async () => (await storedOn(two)).length === 2, "the changes of both windows in the storage");
  await lookNow(two);
  await two.waitForTimeout(200);
  assert.equal((await shown(second)).includes("One"), false, "the first window is still open and sends its own changes");
  await one.close();
  await until(async () => {
    await lookNow(two); // Chrome needs a moment until it knows that the other window is gone
    return (await shown(second)).includes("One");
  }, "the change of the closed window, also without signal");
  await findSignal(two);
  await lookNow(two);
  await arrives("One", "Two");
  assert.equal((await onServer(here)).edits.length, 2, "each of them once");
  await until(async () => !(await storedOn(two)).length, "empty drawers");
  await two.context().close();
});

test("a window sends at once when somebody leaves it, and asks for nothing while nobody sees it", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  const turn = (isHidden: boolean) => page.evaluate(isHidden => {
    Object.defineProperty(document, "hidden", { value: isHidden, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  }, isHidden);
  const isSentAtOnce = page.waitForRequest("**/edits", { timeout: 400 }); // it would wait longer than that for more letters
  await make(draft, add("Fouls"));
  await turn(true);
  await isSentAtOnce;
  await saved(page, draft);
  let calls = 0;
  page.on("request", request => { if (request.url().includes("/designs/match")) calls++; });
  await lookNow(page);
  await page.waitForTimeout(300);
  assert.equal(calls, 0);
  await turn(false);
  await until(async () => calls === 1, "a look when somebody is back");
  await page.context().close();
});

/* ---------- the server says no, or its answer gets lost ---------- */

test("a change that the server refuses is taken back alone, and those before and after it are saved", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  await page.route("**/edits", route => (route.request().postData()!.includes("Strange")
    ? route.fulfill({ status: 400, contentType: "application/json", body: '{"error":"The server could not read this change."}' }) : route.continue()));
  await draft.evaluate((draft, changes) => { for (const edit of changes) draft.make([edit]); }, [add("One"), add("Strange"), add("Three")]);
  await saved(page, draft);
  assert.deepEqual([(await onTheServer()).slice(0, 3), (await shown(draft)).slice(0, 3)], [["Three", "One", "Auto cycles"], ["Three", "One", "Auto cycles"]]);
  assert.equal(await draft.evaluate(({ refused }) => refused.value), true, "the frame says so");
  await make(draft, add("Four"));
  assert.equal(await draft.evaluate(({ refused }) => refused.value), false);
  await page.context().close();
});

test("a change that would leave something nobody can read is not even made here, so the editor goes on without signal", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await loseSignal(page);
  await make(draft, { do: "set", part: AUTO_ID, key: "label", to: null });
  assert.deepEqual(await draft.evaluate(({ refused, waiting, canUndo }) => [refused.value, waiting.value.length, canUndo.value]), [true, 0, false]);
  await make(draft, add("Fouls"));
  await page.getByText("Fouls").first().waitFor();
  await page.context().close();
});

test("an answer that gets lost does no harm: the change counts once, also when it comes again after somebody has published it", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await loseAnswers(page);
  await make(draft, { do: "remove", part: DRIVER_ID });
  await until(async () => !(await onTheServer()).includes("Driver rank"), "the change on the server");
  await page.close(); // the laptop is shut before it has heard of that

  const { doc, edits } = await onServer(here), { base, known } = (await openFile())!;
  await publish(here.db, "match", { doc, base, same: [], note: "", edits: edits.map(({ id }) => id) }, "Priya");
  await publishNow(here, "match", (live: FormDoc) => {
    live.pages[1]!.items.unshift(known.find(({ id }) => id === DRIVER_ID)!); // somebody has brought it back since
    return live;
  });
  const again = await page.context().newPage(), next = await openEditor(again, here.url);
  await saved(again, next);
  assert.ok((await shown(next)).includes("Driver rank"), "it is not taken off a second time");
  assert.deepEqual((await onServer(here)).edits, []);
  await again.context().close();
});

test("what is changed while an answer is on its way follows it, also when everything is asked for anew", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), gate = Promise.withResolvers<void>();
  await saved(page, draft);
  await page.route("**/edits", async route => {
    const answer = await route.fetch();
    await gate.promise;
    await route.fulfill({ response: answer });
  }, { times: 1 });
  await make(draft, add("One"));
  await arrives("One");
  const loaded = draft.evaluate(draft => draft.load());
  await make(draft, add("Two"));
  gate.resolve();
  await loaded;
  assert.deepEqual([(await shown(draft)).slice(0, 2), (await onTheServer()).slice(0, 2)], [["Two", "One"], ["Two", "One"]]);
  await page.context().close();
});

/* ---------- one step ---------- */

test("letters typed into one box are one step and few changes, and the next box is a step of its own", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  const type = (part: string, words: string) => draft.evaluate((draft, [part, words]) => {
    for (let n = 1; n <= words!.length; n++) draft.make([{ do: "set", part: part!, key: "label", to: words!.slice(0, n) }], true);
  }, [part, words]);
  await type(AUTO_ID, "Auto fuel");
  await type(TELEOP_ID, "Fuel");
  await saved(page, draft);
  assert.deepEqual([(await onTheServer()).slice(0, 2), (await onServer(here)).edits.length], [["Auto fuel", "Fuel"], 2]);
  await draft.evaluate(draft => { draft.undo(); });
  assert.deepEqual((await shown(draft)).slice(0, 2), ["Auto fuel", "Teleop cycles"]);
  await draft.evaluate(draft => { draft.undo(); });
  assert.deepEqual((await shown(draft)).slice(0, 2), ["Auto cycles", "Teleop cycles"]);
  await draft.evaluate(draft => { draft.redo(); });
  assert.deepEqual((await shown(draft)).slice(0, 2), ["Auto fuel", "Teleop cycles"]);
  await page.context().close();
});

test("while nobody changes anything the screen is not worked out anew, however often it looks at the server", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  const before = await draft.evaluateHandle(({ doc }) => doc.value), answered = page.waitForResponse("**/edits");
  await lookNow(page);
  await answered;
  await page.waitForTimeout(100);
  assert.equal(await draft.evaluate(({ doc }, before) => doc.value === before, before), true);
  await page.context().close();
});

/* ---------- two admins ---------- */

/** Sam and Priya with the same form open. both() waits until each of them sees everything. */
async function together() {
  const [sam, priya] = [await here.admin(), await here.admin({ name: "Priya" })], [his, hers] = [await openEditor(sam, here.url), await openEditor(priya, here.url)];
  const both = async () => {
    await saved(sam, his);
    await saved(priya, hers);
    await Promise.all([lookNow(sam), lookNow(priya)]);
    const all = await onTheServer();
    await until(async () => [await shown(his), await shown(hers)].every(one => one.join() === all.join()), "the same on both screens");
    return all;
  };
  return { his, hers, both, end: () => Promise.all([sam, priya].map(page => page.context().close())) };
}
const undo = (draft: Draft) => draft.evaluate(draft => { draft.undo(); });

test("Undo leaves alone what somebody else has set or moved since", async () => {
  const { his, hers, both, end } = await together();
  await make(his, rename(AUTO_ID, "Auto fuel"));
  await both();
  await make(hers, rename(AUTO_ID, "Fuel in auto"));
  await both();
  await undo(his);
  assert.equal((await both())[0], "Fuel in auto");

  await make(his, { do: "move", part: AUTO_ID, home: FINISH, after: null });
  await both();
  await make(hers, { do: "move", part: AUTO_ID, home: BIG, after: TELEOP_ID });
  await both();
  await undo(his);
  assert.deepEqual((await both()).slice(0, 2), ["Teleop cycles", "Fuel in auto"]);
  await end();
});

test("somebody goes back to an earlier version and thinks again: what the other one has added meanwhile stays, both ways", async () => {
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[0]!.items = doc.pages[0]!.items.slice(1); return doc; });
  const { his, hers, both, end } = await together(), { versions } = (await openFile())!, first = (await openFile(versions[1]!.id))!.doc;
  await make(his, ...editsTo((await his.evaluate(({ doc }) => doc.value))!, first));
  assert.deepEqual((await both()).slice(0, 2), ["Auto cycles", "Teleop cycles"]);
  await make(hers, add("Fouls"));
  await both();
  await undo(his);
  assert.deepEqual((await both()).slice(0, 2), ["Fouls", "Teleop cycles"]);
  await his.evaluate(draft => { draft.redo(); });
  assert.deepEqual((await both()).toSorted(), [...labels(first), "Fouls"].toSorted());
  await end();
});

test("a version that somebody publishes in the terminal comes in, with the changes of this editor on top and nothing left to undo", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await make(draft, add("Mine"));
  await saved(page, draft);
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[1]!.items.push(counter("q_terminal", "From the terminal")); return doc; });
  await make(draft, add("Later"));
  await saved(page, draft);
  assert.deepEqual(await shown(draft), [
    "Later", "Mine", "Auto cycles", "Teleop cycles", "Broke down?", "Driver rank", "Defense rank", "Comments", "From the terminal",
  ]);
  assert.equal(await draft.evaluate(({ canUndo }) => canUndo.value), false, "a step back would lead into the version before");
  await page.context().close();
});
