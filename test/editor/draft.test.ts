// The draft behind the editor: no change may ever get lost, whatever happens to the signal, the page, the server or another admin.
// In real Chrome, against the real server. The changes are made without the panel, which has tests of its own.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile } from "../../src/server/db/designs.ts";
import { makeDesign, throwAway } from "../../src/server/db/drafts.ts";
import { lendRights } from "../../src/server/db/people.ts";
import { publish } from "../../src/server/db/publish.ts";
import { AT_ONCE } from "../../src/shared/api.ts";
import { editsTo, type Edit } from "../../src/shared/draft.ts";
import { itemsOf } from "../../src/shared/form.ts";
import type { Doc, FormDoc, Item } from "../../src/shared/types.ts";
import { counter, sealed } from "../help/app.ts";
import { resize } from "../help/measure.ts";
import { draftOn, faultsIn, lookNow, make, onServer, openEditor, saved, storedOn, until, type Draft } from "../help/screens/draft.ts";
import { publishNow } from "../help/screens/event.ts";
import { AUTO_ID, BROKE_ID, DRIVER_ID, join, press, TELEOP_ID } from "../help/screens/scout.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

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
/** Another screen of the app, without loading it anew. */
const goTo = (page: Page, path: string) => page.evaluate(path => { history.pushState(null, "", path); dispatchEvent(new PopStateEvent("popstate")); }, path);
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

test("whoever leaves the editor without signal has nothing more to do: it goes on trying behind all other screens, in portions", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), sent: number[] = [];
  await saved(page, draft);
  await loseSignal(page);
  await make(draft, ...Array.from({ length: AT_ONCE }, (_, n) => rename(AUTO_ID, "Auto " + n)), add("Fouls"));
  await goTo(page, "/mine");
  await page.getByText(AT_ONCE + 1 + " changes to Match are only on this device. They are sent by themselves.").waitFor();
  page.on("request", request => { if (request.url().endsWith("/edits")) sent.push(request.postDataJSON().edits.length); });
  await findSignal(page);
  await arrives("Fouls");
  await until(async () => sent.includes(1), "the last portion");
  assert.equal(Math.max(...sent), AT_ONCE);
  await page.getByText("only on this device").waitFor({ state: "detached" });
  await page.context().close();
});

test("when the app is opened again without the editor, every screen says what is only on this device, and it goes out as soon as there is signal", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  await loseSignal(page);
  await make(draft, add("Fouls"), rename(AUTO_ID, "Auto fuel"));
  await until(async () => (await storedOn(page)).length === 2, "both changes in the storage");
  await page.close();
  const evening = await page.context().newPage(), says = evening.getByText("2 changes to Match are only on this device. They are sent by themselves.");
  await evening.goto(here.url);
  await says.waitFor();
  await here.db.query("delete from app.draft_edits"); // a window that is closed sends what it still can
  for (const [path, title] of [["/results", "Teams"], ["/mine", "My reports"], ["/setup", "Setup"]] as const) {
    await goTo(evening, path);
    await evening.getByRole("heading", { name: title, exact: true }).waitFor();
    await says.waitFor();
  }
  await findSignal(evening);
  await arrives("Fouls", "Auto fuel");
  await evening.getByText("only on this device").waitFor({ state: "detached" });
  assert.deepEqual(await storedOn(evening), []);
  await evening.context().close();
});

test("a window that stays open notices by itself that another one was closed, and says what it has left behind", async () => {
  const page = await here.admin(), other = await page.context().newPage(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  await other.goto(here.url);
  await other.getByRole("heading", { name: "Hi, Sam" }).waitFor();
  await loseSignal(page);
  await make(draft, add("Fouls"));
  await until(async () => (await storedOn(page)).length === 1, "the change in the storage");
  await page.close();
  await other.getByText("1 change to Match is only on this device.").waitFor();
  await other.context().close();
});

test("below an open form nothing is said about them, because in a match the big buttons need the room, and the next screen says it again", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), says = page.getByText("1 change to Match is only on this device.");
  await saved(page, draft);
  await loseSignal(page);
  await make(draft, add("Fouls"));
  await goTo(page, "/");
  await says.waitFor();
  await press(page, /^Q9 /);
  await page.locator(".big-key").first().waitFor();
  assert.equal(await says.count(), 0);
  await press(page, "Back");
  await says.waitFor();
  await page.context().close();
});

test("a device that cannot store says that the window has to stay open, and stores as soon as it can", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), state = page.locator(".state span");
  await saved(page, draft);
  const real = await page.evaluateHandle(() => IDBObjectStore.prototype.put);
  const fill = () => page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await fill();
  await loseSignal(page);
  await make(draft, add("Fouls"));
  await state.getByText("No signal. 1 change is only in this window. This device cannot store it, so keep the window open.").waitFor();
  assert.deepEqual(await storedOn(page), []);
  await page.evaluate(real => { IDBObjectStore.prototype.put = real; }, real);
  await lookNow(page);
  await state.getByText("No signal. 1 change is only on this device. It is sent by itself.").waitFor();
  assert.equal((await storedOn(page)).length, 1);

  await fill();
  await make(draft, add("Drops"));
  await goTo(page, "/mine"); // the editor is closed and the window is not, so nothing is lost
  await page.getByText("2 changes to Match are only on this device.").waitFor();
  assert.equal((await storedOn(page)).length, 1);
  await findSignal(page);
  await lookNow(page);
  await arrives("Fouls", "Drops");
  await page.context().close();
});

/* ---------- somebody else, and forms that are gone ---------- */

for (const isSent of [true, false])
  test("what is left when borrowed rights end is named, and the next admin decides about it: " + (isSent ? "it is sent" : "it is thrown away"), async () => {
    const page = await here.phone({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
    await join(page, here.url, "Mia");
    const [device] = await here.db.query("select id from app.devices where name = 'Mia'");
    const lend = async (hours: number) => { await lendRights(here.db, device!.id, hours); await lookNow(page); };
    await lend(2);
    await page.getByRole("link", { name: "Setup" }).waitFor();
    const draft = await openEditor(page, here.url);
    await saved(page, draft);
    await loseSignal(page);
    await make(draft, rename(AUTO_ID, "Auto fuel"));
    await lendRights(here.db, device!.id, 0); // the two hours are over
    await findSignal(page);
    await Promise.all([page.waitForResponse("**/edits"), lookNow(page)]); // the server says no to the change
    await page.getByText("This device is no admin any more. 1 change to Match is only on it.").waitFor();
    await page.getByRole("heading", { name: "Hi, Mia" }).waitFor(); // the editor is gone

    await goTo(page, "/mine");
    await button(page, "Change name").click();
    await page.locator(".phone [name=name]").fill("Theo");
    await page.locator(".phone").getByRole("button", { name: "Change name" }).click();
    await page.getByText("Scout: Theo").waitFor();
    await lend(2);
    await page.getByText("Mia has left 1 change to Match on this device.").waitFor();
    for (const width of [320, 1280]) {
      await resize(page, width, 640);
      assert.deepEqual(await faultsIn(page, ".left"), [], width + " px");
    }
    await goTo(page, "/edit/match");
    const theirs = await draftOn(page);
    await page.waitForFunction(({ doc }) => doc.value, theirs);
    await saved(page, theirs);
    assert.deepEqual([(await onServer(here)).edits, (await shown(theirs))[0]], [[], "Auto cycles"], "nothing of it is sent without a word");
    assert.equal(await theirs.evaluate(({ canUndo }) => canUndo.value), false, "nobody takes back the steps of somebody else");
    if (isSent) { // that takes a while, and the admin goes on with something else
      const slow = Promise.withResolvers<void>();
      await page.route("**/edits", async route => { await slow.promise; await route.continue(); });
      await button(page, "Send it").click();
      await button(page, "One moment").waitFor();
      await goTo(page, "/mine");
      await button(page, "Change name").click();
      slow.resolve();
    } else {
      await button(page, "Throw it away").click();
      await sayYes(page, "Throw it away");
    }
    await page.getByText("Mia has left").waitFor({ state: "detached" });
    assert.deepEqual([(await onTheServer())[0], await storedOn(page)], [isSent ? "Auto fuel" : "Auto cycles", []]);
    if (isSent) {
      await page.waitForTimeout(700); // it would rest and go to the title now
      assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("name")), "name");
    } else await page.waitForFunction(() => document.activeElement!.tagName === "H1"); // the button is gone
    await page.context().close();
  });

test("whoever types while something is sent that somebody else has left goes on with that", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), name = page.locator(".phone [name=name]");
  const slow = Promise.withResolvers<void>();
  await saved(page, draft);
  await loseSignal(page);
  await make(draft, rename(AUTO_ID, "Auto fuel"));
  await goTo(page, "/mine");
  await page.getByText("1 change to Match is only on this device.").waitFor();
  await button(page, "Change name").click();
  await name.fill("Priya"); // she has the laptop now
  await page.locator(".phone").getByRole("button", { name: "Change name" }).click();
  await findSignal(page);
  await lookNow(page);
  await page.route("**/edits", async route => { await slow.promise; await route.continue(); });
  await button(page, "Send it").click();
  await button(page, "Change name").click();
  await name.fill("Priya");
  slow.resolve();
  await page.getByText("Sam has left").waitFor({ state: "detached" });
  await page.keyboard.type(" M");
  assert.equal(await name.inputValue(), "Priya M");
  await page.context().close();
});

test("whoever is in the editor when borrowed rights end reads so, also when nothing is left", async () => {
  const page = await here.phone({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  await join(page, here.url, "Mia");
  const lend = async (hours: number) => {
    await here.db.query("update app.devices set admin_until = now() + $1 * interval '1 hour' where name = 'Mia'", [hours]);
    await lookNow(page);
    if (hours) await page.getByRole("link", { name: "Setup" }).waitFor(); // the rights have arrived
  };
  const words = page.getByText("This device is no admin any more.");
  await goTo(page, "/edit/match");
  await page.getByRole("heading", { name: "Hi, Mia" }).waitFor();
  assert.equal(await words.count(), 0, "a scout who follows a link never was one");
  await goTo(page, "/");
  await lend(2);
  await saved(page, await openEditor(page, here.url));
  assert.equal(await words.count(), 0);
  await lend(0);
  await words.waitFor();
  await page.getByRole("link", { name: "Results" }).click();
  await words.waitFor({ state: "detached" });
  await lend(2);
  await saved(page, await openEditor(page, here.url));
  await page.clock.setFixedTime(new Date(Date.now() + 3 * 60 * 60 * 1000)); // the phone was in a bag, and opens the same screen again
  await page.reload();
  await words.waitFor();
  await page.context().close();
});

test("what waits for a form that somebody has thrown away goes with it, the person reads so once, and the next form of that name gets nothing", async () => {
  const climb = () => makeDesign(here.db, { doc: { kind: "form", title: "Climb", about: "robot", pages: [{ id: "p_climb001", title: "Climb", items: [] }] } }, "Priya");
  const page = await here.admin(), slug = await climb(), draft = await openEditor(page, here.url, slug);
  const isUntouched = async () => assert.deepEqual([labels((await onServer(here, slug)).doc), await storedOn(page, slug)], [[], []]);
  await saved(page, draft);
  await loseSignal(page);
  await make(draft, add("Falls", "p_climb001"), add("Climbs", "p_climb001"));
  await goTo(page, "/mine");
  await page.getByText("2 changes to Climb are only on this device.").waitFor();
  await throwAway(here.db, slug);
  assert.equal(await climb(), slug);
  await findSignal(page);
  await lookNow(page);
  await page.getByRole("alert").getByText("Somebody has thrown Climb away, and with it 2 changes that were only on this device.").waitFor();
  await isUntouched();

  const next = await openEditor(page, here.url, slug); // now the same with the editor open
  await saved(page, next);
  await loseSignal(page);
  await make(next, add("Falls", "p_climb001"));
  await throwAway(here.db, slug);
  await climb();
  await findSignal(page);
  await lookNow(page);
  await page.getByText("This form or screen is not there any more. Somebody has thrown it away.").waitFor();
  await page.getByRole("alert").getByText("Somebody has thrown Climb away, and with it 1 change that was only on this device.").waitFor();
  await isUntouched();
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

for (const status of [400, 413]) test("a change that the server refuses with " + status + " is taken back alone, and those before and after it are saved", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await saved(page, draft);
  await page.route("**/edits", route => (route.request().postData()!.includes("Strange")
    ? route.fulfill({ status, json: { error: "The server could not read this change." } }) : route.continue()));
  await draft.evaluate((draft, changes) => { for (const edit of changes) draft.make([edit]); }, [add("One"), add("Strange"), add("Three")]);
  await saved(page, draft);
  assert.deepEqual([(await onTheServer()).slice(0, 3), (await shown(draft)).slice(0, 3)], [["Three", "One", "Auto cycles"], ["Three", "One", "Auto cycles"]]);
  assert.equal(await draft.evaluate(({ refused }) => refused.value), 1, "the frame says so");
  await page.getByRole("alert").getByText("The server could not read this change.").waitFor(); // or nobody would know what to do about it
  await make(draft, add("Four"));
  assert.equal(await draft.evaluate(({ refused }) => refused.value), 0);
  await page.context().close();
});

test("a change that would leave something nobody can read is not even made here, so the editor goes on without signal", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await loseSignal(page);
  await make(draft, { do: "set", part: AUTO_ID, key: "label", to: null });
  assert.deepEqual(await draft.evaluate(({ refused, waiting, canUndo }) => [refused.value, waiting.value.length, canUndo.value]), [1, 0, false]);
  const options = Array.from({ length: 600 }, (_, n) => ({ id: "o_" + n, label: "Option " + n }));
  await make(draft, { do: "add", value: { ...counter("q_drive_00", "Drive"), options }, home: BIG, after: null });
  await page.getByRole("alert").getByText("pages, questions and options, and more than 600 do not work.").waitFor();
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

test("a letter takes only the place of the letter before, and not that of a change which a closed window has left behind meanwhile", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url), other = await page.context().newPage(), left = await openEditor(other, here.url);
  const type = (words: string) => draft.evaluate((draft, [part, words]) => { draft.make([{ do: "set", part: part!, key: "label", to: words }], true); }, [AUTO_ID, words]);
  await saved(page, draft);
  const gate = Promise.withResolvers<void>();
  let isBad = true;
  await page.route("**/edits", async route => { // the first letters are answered slowly, and what comes after them does not get through
    if (!isBad) return route.continue();
    if (route.request().postData()!.includes("Left behind")) return route.abort();
    const answer = await route.fetch();
    await gate.promise;
    await route.fulfill({ response: answer });
  });
  const isOnItsWay = page.waitForRequest(request => !!request.postData()?.includes("Auto f"));
  await type("Auto f");
  await isOnItsWay;
  await other.route("**/api/**", route => route.abort());
  await make(left, add("Left behind"));
  await until(async () => JSON.stringify(await storedOn(other)).includes("Left behind"), "the change in the storage");
  await other.close();
  await until(async () => { // Chrome needs a moment until it knows that the other window is gone
    await lookNow(page);
    return draft.evaluate(({ waiting }) => waiting.value.length === 2);
  }, "the change of the closed window, while the letters are on their way");
  await here.db.query("delete from app.draft_edits where edit->>'do' = 'add'"); // a window that is closed sends what it still can
  gate.resolve();
  await page.waitForFunction(({ trouble }) => trouble.value, draft);
  await type("Auto fu");
  isBad = false;
  await lookNow(page);
  await arrives("Left behind", "Auto fu");
  await page.context().close();
});

test("letters that arrive after the app has given up waiting for that do not take the place of those that were typed since", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  const type = (words: string) => draft.evaluate((draft, [part, words]) => {
    draft.make([{ do: "set", part: part!, key: "label", to: words }], true);
  }, [AUTO_ID, words]);
  await saved(page, draft);
  let stuck = ""; // somewhere in the network, with the first letters in it
  await page.route("**/edits", async route => {
    const body = route.request().postData()!;
    if (stuck || !body.includes("Auto f")) return route.continue();
    stuck = body;
    await route.abort();
  });
  await type("Auto f");
  await page.waitForFunction(({ trouble }) => trouble.value, draft);
  await type("Auto fuel");
  await lookNow(page);
  await saved(page, draft);
  const post = (body: string) => fetch("/api/admin/designs/match/edits", { method: "POST", headers: { "content-type": "application/json" }, body })
    .then(answer => answer.status);
  assert.equal(await page.evaluate(post, stuck), 200);
  assert.equal((await onTheServer())[0], "Auto fuel");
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
const redo = (draft: Draft) => draft.evaluate(draft => { draft.redo(); });
const itemCalled = (doc: Doc | null, label: string): Item | undefined => itemsOf(doc as FormDoc).find(item => item.label === label);

test("Undo leaves alone what somebody else has set or moved since", async () => {
  const { his, hers, both, end } = await together();
  await make(his, rename(AUTO_ID, "Auto fuel"));
  await both();
  await make(hers, rename(AUTO_ID, "Fuel in auto"));
  await both();
  await undo(his);
  assert.equal((await both())[0], "Fuel in auto");

  for (const [home, after, there, words] of [[FINISH, null, TELEOP_ID, "from another page"], [BIG, BROKE_ID, null, "on the same page"]] as const) {
    await make(his, { do: "move", part: AUTO_ID, home, after });
    await both();
    await make(hers, { do: "move", part: AUTO_ID, home: BIG, after: there });
    const before = await both();
    await undo(his);
    assert.deepEqual(await both(), before, words);
  }
  await end();
});

test("when Undo has nothing to take back, because somebody else has the last word, the Redo after it brings back nothing older", async () => {
  const { his, hers, both, end } = await together();
  await make(his, rename(AUTO_ID, "Auto fuel"));
  await make(his, rename(TELEOP_ID, "Fuel"));
  await undo(his);
  await both();
  await make(hers, rename(AUTO_ID, "Fuel in auto"));
  const before = (await both()).join();
  await undo(his);
  await redo(his);
  assert.equal((await both()).join(), before);
  await redo(his);
  assert.deepEqual((await both()).slice(0, 2), ["Fuel in auto", "Fuel"]);
  await end();
});

test("Undo and then Redo of a new question brings back what somebody else has filled in since", async () => {
  const { his, hers, both, end } = await together();
  await make(his, { do: "add", value: { id: "q_climb0001", type: "choice", label: "", width: "full", set: {}, options: [] }, home: FINISH, after: null });
  await both();
  await make(hers, rename("q_climb0001", "Climb"), { do: "add", value: { id: "o_level0001", label: "Level 1" }, home: "q_climb0001", after: null });
  await both();
  await undo(his);
  assert.ok(!(await both()).includes("Climb"));
  await redo(his);
  assert.ok((await both()).includes("Climb"));
  assert.deepEqual(itemCalled((await onServer(here)).doc, "Climb")!.options!.map(({ label }) => label), ["Level 1"]);
  await end();
});

test("whoever types on after somebody else has changed the box goes back to the words of the other one, and not past them", async () => {
  const { his, hers, both, end } = await together();
  const type = (words: string) => his.evaluate((draft, [part, words]) => { draft.make([{ do: "set", part: part!, key: "label", to: words }], true); }, [AUTO_ID, words]);
  await type("Auto f");
  await both();
  await make(hers, rename(AUTO_ID, "Fuel in auto"));
  await both();
  await type("Fuel in auto?");
  await undo(his);
  assert.equal((await both())[0], "Fuel in auto");
  await undo(his);
  assert.equal((await both())[0], "Fuel in auto", "what he has typed before is not what stands there");
  await end();
});

test("Undo works on after somebody else has published and after a look at another form", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await make(draft, add("Fouls"));
  await make(draft, { do: "move", part: AUTO_ID, home: BIG, after: BROKE_ID });
  await make(draft, { do: "remove", part: "q_fouls_00" }); // by mistake
  await saved(page, draft);
  const { doc, edits } = await onServer(here), { base } = (await openFile())!;
  await publish(here.db, "match", { doc, base, same: [], note: "", edits: edits.map(({ id }) => id) }, "Priya");
  await lookNow(page);
  await page.waitForFunction(({ file }) => file.value!.versions.length === 2, draft);
  await goTo(page, "/edit/pit");
  await page.waitForFunction(() => document.title.startsWith("Edit Pit"));
  await goTo(page, "/edit/match");
  await page.waitForFunction(() => document.title.startsWith("Edit Match"));
  const again = await draftOn(page);
  await undo(again);
  assert.deepEqual((await shown(again)).slice(0, 4), ["Fouls", "Teleop cycles", "Broke down?", "Auto cycles"]);
  await undo(again);
  assert.deepEqual((await shown(again)).slice(0, 2), ["Fouls", "Auto cycles"], "the place it had before is known too");
  await page.context().close();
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

test("a version that somebody publishes in the terminal comes in, with the changes of this editor on top", async () => {
  const page = await here.admin(), draft = await openEditor(page, here.url);
  await make(draft, add("Mine"));
  await saved(page, draft);
  await publishNow(here, "match", (doc: FormDoc) => { doc.pages[1]!.items.push(counter("q_terminal", "From the terminal")); return doc; });
  await make(draft, add("Later"));
  await saved(page, draft);
  assert.deepEqual(await shown(draft), [
    "Later", "Mine", "Auto cycles", "Teleop cycles", "Broke down?", "Driver rank", "Defense rank", "Comments", "From the terminal",
  ]);
  await page.context().close();
});

for (const [isOlder, isBack, more] of [
  [false, false, ""], [true, false, ", also when a version is lost together with it"], [true, true, ", also when a phone brings that version back first"],
] as const)
  test("what an open editor has saved is there again after a backup from before was put back, in the same order and once" + more, async () => {
    const { base: first } = (await openFile())!, mia = await here.scout("Mia");
    const version = isOlder && await publishNow(here, "match", (doc: FormDoc) => ({ ...doc, title: "Matches" }));
    const page = await here.admin(), draft = await openEditor(page, here.url);
    await make(draft, add("Fouls"));
    await saved(page, draft);
    const [morning] = await here.db.query("select max(id) as last from app.draft_edits");
    await make(draft, rename("q_fouls_00", "Fouls called"), add("Drops"));
    await saved(page, draft);
    await here.db.query("delete from app.draft_edits where id > $1", [isOlder ? 0 : morning!.last]); // as the backup had it
    if (isOlder) await here.db.query("alter table app.design_versions disable trigger all");
    if (isOlder) await here.db.query("update app.designs set live = $1 where slug = 'match'", [first]);
    if (isOlder) await here.db.query("delete from app.design_versions where number = 2");
    if (version && isBack) await mia("PUT", "/api/versions/" + version.id, { version: await sealed(here.db, version) });
    assert.equal((await openFile())!.versions.length, isBack ? 2 : 1);
    await lookNow(page);
    await arrives("Drops", "Fouls called");
    await saved(page, draft);
    const both = [await shown(draft), await onTheServer()].map(all => all.slice(0, 3));
    assert.deepEqual(both, [["Drops", "Fouls called", "Auto cycles"], ["Drops", "Fouls called", "Auto cycles"]]);
    assert.equal((await onServer(here)).edits.length, 3);
    await page.context().close();
  });
