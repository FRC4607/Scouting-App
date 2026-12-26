// Filling in: every tap is stored, one question at most before saving, and "Saved" is only said when it is true.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { doubleTap } from "../help/hands.ts";
import { publishNow } from "../help/screens/event.ts";
import {
  AUTO, AUTO_ID, begin, BROKE_ID, bumper, COMMENTS_ID, countsOn, DEFENSE_ID, DRIVER_ID, named, open, openForm, press, settled, shows, tap,
  TELEOP, TELEOP_ID, title, undo,
} from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { untilStored, untilTyped } from "../help/screens/storage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));


/* ---------- every tap ---------- */

test("a refresh brings the form back as it was: the counts, Undo and the page", async () => {
  const { page, end } = await openForm(here);
  await tap(page, AUTO, 2);
  await tap(page, TELEOP, 1);
  await untilStored(page, ({ reports }) => reports[0]!.taps.length === 3);
  await page.reload();
  await undo(page, "Teleop cycles 1");
  await shows(page, ".big-key", /Auto cycles .* 2$/);
  await press(page, "Next: Finish");
  await untilStored(page, ({ reports }) => reports[0]!.page === 1);
  await page.reload();
  await title(page, "Match, Finish"); // although nothing was answered there yet
  await page.getByRole("textbox", { name: "Comments" }).fill("Quick on the left");
  await untilTyped(page, "Quick on the left");
  await page.reload();
  await title(page, "Match, Finish");
  assert.equal(await page.getByRole("textbox", { name: "Comments" }).inputValue(), "Quick on the left");
  await end();
});

test("when the phone closes the app in the middle of a match, the form is open again, and the Scout screen after the scout has left it", async () => {
  const { page, end } = await openForm(here), context = page.context();
  await tap(page, TELEOP, 3);
  await undo(page, "Teleop cycles 3");
  await untilStored(page, ({ reports }) => reports[0]!.taps.length === 3);
  await page.close();
  const again = await context.newPage();
  await open(again, here.url);
  await bumper(again, /9978 Static Shock Q9 Red 2/);
  await undo(again, "Teleop cycles 3");
  await press(again, "Back");
  await title(again, /^Hi, /);
  await untilStored(again, ({ open }) => !open);
  await again.close();
  const last = await context.newPage();
  await open(last, here.url);
  await title(last, /^Hi, /);
  await end();
});

test("Undo takes back the latest change of a count, also one from the last page, and then the question counts as not tapped again", async () => {
  const { page, end } = await openForm(here);
  await tap(page, TELEOP, 2);
  await press(page, "Next: Finish");
  assert.equal(await countsOn(page), "Auto cycles Not tapped 0, Teleop cycles 2, Broke down? Not tapped No Yes");
  await tap(page, "One more, Teleop cycles", 3);
  await tap(page, "One more, Auto cycles", 1);
  await press(page, "Match");
  await undo(page, "Auto cycles 1");
  await press(page, /^Undo/);
  await undo(page, "Teleop cycles 5");
  await press(page, /^Undo/);
  await undo(page, "Teleop cycles 4");
  await press(page, "Next: Finish");
  assert.match(await countsOn(page), /^Auto cycles Not tapped 0, Teleop cycles 4,/);
  await end();
});

/* ---------- the screen stays on ---------- */

interface Locks {
  asked: number;
  held: number; // while it is more than 0, the phone keeps its screen on
  isRefused: boolean;
  answer: Promise<void>; // of the browser, which can take its time
}
/** The Scout screen in a browser whose answers a test can choose. */
async function beginWithLocks() {
  const phone = await begin(here);
  await phone.page.addInitScript(standInForLocks);
  await phone.page.reload();
  await settled(phone.page);
  return phone;
}
/** Runs in the page. */
function standInForLocks(): void {
  const locks: Locks = { asked: 0, held: 0, isRefused: false, answer: Promise.resolve() };
  const request = async () => {
    locks.asked++;
    await locks.answer;
    if (locks.isRefused || document.hidden) throw new DOMException("The phone wants to save its battery.", "NotAllowedError");
    locks.held++;
    let isHeld = true;
    const release = async () => { if (isHeld) locks.held--; isHeld = false; };
    document.addEventListener("visibilitychange", () => { if (document.hidden) void release(); });
    return { release, get released() { return !isHeld; } };
  };
  Object.defineProperty(navigator, "wakeLock", { value: { request } });
  Object.assign(window, { locks });
}
type WithLocks = Window & { locks: Locks };
/** Waits until the browser was asked so often, and so many locks are held: "2 asked, 1 held". */
async function locksAre(page: Page, wanted: string, why?: string): Promise<void> {
  const said = () => page.evaluate(() => {
    const { asked, held } = (window as unknown as WithLocks).locks;
    return asked + " asked, " + held + " held";
  });
  for (const end = Date.now() + 20_000; Date.now() < end && await said() !== wanted;) await page.waitForTimeout(20);
  assert.equal(await said(), wanted, why);
}
/** Another app comes to the front, or this one again. */
const putAway = (page: Page, isAway: boolean) => page.evaluate(isAway => {
  Object.defineProperty(document, "hidden", { configurable: true, value: isAway });
  document.dispatchEvent(new Event("visibilitychange"));
}, isAway);

test("the screen stays on while a report is open, also after another app was in front, and may go dark as soon as it is left", async () => {
  const { page, end } = await beginWithLocks();
  await locksAre(page, "0 asked, 0 held", "not between two matches");
  await press(page, /^Q9 /);
  await tap(page, TELEOP, 3);
  await locksAre(page, "1 asked, 1 held");
  await putAway(page, true);
  await locksAre(page, "1 asked, 0 held");
  await putAway(page, false);
  await locksAre(page, "2 asked, 1 held");
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await locksAre(page, "2 asked, 0 held");
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await locksAre(page, "2 asked, 0 held", "nor while somebody only reads");
  await press(page, "Correct this report");
  await locksAre(page, "3 asked, 1 held");
  await press(page, "Back");
  await locksAre(page, "3 asked, 0 held");
  await end();
});

test("a browser that does not keep the screen on is asked again with the next tap, and the scout hears nothing of it", async () => {
  const { page, end } = await beginWithLocks(), refuse = (isRefused: boolean) =>
    page.evaluate(isRefused => { (window as unknown as WithLocks).locks.isRefused = isRefused; }, isRefused);
  await refuse(true);
  await press(page, /^Q10 /);
  await tap(page, TELEOP, 2);
  await undo(page, "Teleop cycles 2");
  await locksAre(page, "3 asked, 0 held");
  assert.equal(await page.locator(".said").innerText(), "");
  await refuse(false);
  await tap(page, TELEOP, 2);
  await locksAre(page, "4 asked, 1 held");
  await end();
});

test("when the scout has left before the browser answers, the screen does not stay on for the rest of the day", async () => {
  const { page, end } = await beginWithLocks();
  const letGo = await page.evaluateHandle(() => {
    const { promise, resolve } = Promise.withResolvers<void>();
    (window as unknown as WithLocks).locks.answer = promise;
    return resolve;
  });
  await press(page, /^Q9 /);
  await press(page, "Back");
  await letGo.evaluate(answer => answer());
  await page.waitForTimeout(100);
  await locksAre(page, "1 asked, 0 held");
  await end();
});

/* ---------- one question before saving ---------- */

test("when nothing was tapped Save asks once, and It scored nothing makes real zeros", async () => {
  const { page, end, sent } = await openForm(here);
  await press(page, "Next: Finish");
  await press(page, "Save report");
  await shows(page, "dialog", "Nothing was counted. What happened? It scored nothing It did not play Keep filling in");
  await press(page, "Keep filling in");
  await title(page, "Match, Finish");
  assert.equal(await page.locator("dialog").count(), 0);
  await press(page, "Save report");
  await press(page, "It scored nothing");
  await shows(page, ".said", "Saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.outcome, report!.answers[AUTO_ID], report!.answers[TELEOP_ID], report!.answers[DRIVER_ID]], ["played", 0, 0, null]);
  assert.deepEqual(report!.untapped, [BROKE_ID], "the scout has said that the zeros are real, but nothing about breaking down");
  await end();
});

test("It did not play saves no counts, keeps the comment, and can be taken back", async () => {
  const { page, end, sent } = await openForm(here);
  await press(page, "Next: Finish");
  await page.getByRole("textbox", { name: "Comments" }).fill("Never left the pit");
  await press(page, "Save report");
  await press(page, "It did not play");
  await shows(page, ".said", "Saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.outcome, report!.answers, report!.untapped], ["no_show", { [COMMENTS_ID]: "Never left the pit" }, []]);

  await press(page, /^My reports/);
  await shows(page, "[aria-label='Sent']", /Q9 Red 2 9978 Static Shock Sent Did not play$/);
  await press(page, /^Q9 Red 2/);
  await shows(page, ".screen-body", /This robot did not play.* Comments: Never left the pit$/);
  await press(page, "Correct this report");
  await press(page, "It played after all");
  await tap(page, TELEOP, 2);
  await press(page, "Next: Finish");
  assert.equal(await page.getByRole("textbox", { name: "Comments" }).inputValue(), "Never left the pit");
  await press(page, "Save change");
  const [now] = await sent();
  assert.deepEqual([now!.revision, now!.outcome, now!.answers[TELEOP_ID], now!.answers[AUTO_ID]], [2, "played", 2, 0]);
  assert.deepEqual(now!.untapped, [AUTO_ID, BROKE_ID]);
  await end();
});

test("It did not play stands on the last page too: a wrong tap on it takes nothing away, and a saved report can still become one", async () => {
  const { page, end, sent } = await openForm(here);
  await tap(page, TELEOP, 2);
  await press(page, "Next: Finish");
  await press(page, "It did not play");
  await shows(page, ".screen-body", /This robot did not play/);
  await press(page, "It played after all");
  await title(page, "Match, Finish");
  assert.match(await countsOn(page), /^Auto cycles Not tapped 0, Teleop cycles 2,/);
  await press(page, "Save report");
  await press(page, /^My reports/);
  await press(page, /^Q9 Red 2/);
  await press(page, "Correct this report");
  await press(page, "Next: Finish");
  await page.getByRole("textbox", { name: "Comments" }).fill("Was not there");
  await press(page, "It did not play");
  await press(page, "Save change");
  await shows(page, ".said", "Your change is saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.revision, report!.outcome, report!.answers, report!.untapped], [2, "no_show", { [COMMENTS_ID]: "Was not there" }, []]);
  await end();
});

test("a count can be typed on the last page", async () => {
  const { page, end, sent } = await openForm(here);
  await press(page, "Next: Finish");
  await page.getByRole("textbox", { name: "Teleop cycles" }).fill("12");
  await page.getByRole("textbox", { name: "Auto cycles" }).click();
  await page.keyboard.type("3"); // the 0 that stands there is marked, so nobody has to delete it
  assert.match(await countsOn(page), /^Auto cycles 3, Teleop cycles 12,/);
  await press(page, "Save report");
  await shows(page, ".said", "Saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.answers[AUTO_ID], report!.answers[TELEOP_ID], report!.untapped], [3, 12, [BROKE_ID]]);
  await end();
});

test("a form that ends with big buttons gets a page of its own to check the counts", async () => {
  await publishNow(here, "match", doc => ({ ...doc, pages: [doc.pages[1], doc.pages[0]] }));
  const { page, end } = await openForm(here);
  await shows(page, ".tabs", "Finish Match Check");
  await press(page, "Next: Match");
  await tap(page, AUTO);
  await press(page, "Next: Check");
  assert.match(await countsOn(page), /^Auto cycles 1, Teleop cycles Not tapped 0,/);
  await press(page, "Save report");
  await title(page, /^Hi, /);
  await publishNow(here, "match", doc => ({ ...doc, pages: [doc.pages[1], doc.pages[0]] }));
  await end();
});

test("required questions are named once, the form opens where the first one is, and saving without them is possible", async () => {
  await publishNow(here, "match", doc => {
    doc.pages[1].items[0].required = doc.pages[1].items[1].required = true;
    doc.pages.push({ id: "p_last", title: "Last", items: [{ id: "q_last", type: "text", label: "Anything else", width: "full", set: {} }] });
    return doc;
  });
  const { page, end, sent } = await openForm(here);
  await tap(page, AUTO);
  await press(page, "Last");
  await press(page, "Save report");
  await shows(page, "dialog", "2 answers are missing: Driver rank, Defense rank. Save without them Keep filling in");
  await press(page, "Keep filling in");
  await title(page, "Match, Finish");
  assert.equal(await page.getByText("No answer yet").count(), 2);
  await tap(page, "4, Driver rank");
  assert.equal(await page.getByText("No answer yet").count(), 1);
  await press(page, "Last");
  await press(page, "Save report");
  await shows(page, "dialog", /^Defense rank has no answer yet\. Save without it/);
  await press(page, "Save without it");
  await shows(page, ".said", "Saved on this phone.");
  const [report] = await sent();
  assert.deepEqual([report!.answers[DRIVER_ID], report!.answers[DEFENSE_ID]], [4, null]);
  await publishNow(here, "match", doc => {
    doc.pages[1].items[0].required = doc.pages[1].items[1].required = false;
    return { ...doc, pages: doc.pages.slice(0, 2) };
  });
  await end();
});

test("a form with nothing in it is asked about in its own words", async () => {
  const { page, end } = await openForm(here);
  await press(page, "Back");
  await press(page, "Pits");
  await press(page, "9972 Iron Moose, to do");
  await press(page, "Photos");
  await press(page, "Save report");
  await shows(page, "dialog", "This form is still empty. Save it empty Keep filling in");
  await press(page, "Save it empty");
  await shows(page, ".said", "Saved on this phone.");
  await named(page, "9972 Iron Moose, done").waitFor();
  await end();
});

/* ---------- half a second ---------- */

test("a double tap on Next cannot save, and a double tap on Save cannot answer the question that comes up", async () => {
  const { page, end } = await openForm(here, { rests: "real rests" });
  const twice = async (name: string) => {
    await settled(page);
    await doubleTap(named(page, name));
    await settled(page);
  };
  await twice("Next: Finish");
  await title(page, "Match, Finish");
  assert.equal(await page.locator("dialog").count(), 0);
  await twice("Save report");
  await shows(page, "dialog", /^Nothing was counted/);
  await twice("Keep filling in");
  await title(page, "Match, Finish");
  assert.equal(await page.locator("dialog").count(), 0, "the second tap did not press Save below the sheet");
  await end();
});

test("after a change of page the keyboard stands at its title, and after a question at the button that asked", async () => {
  const { page, end } = await openForm(here, { more: { viewport: { width: 1280, height: 720 } } });
  const standsAt = async (words: string) => {
    await settled(page);
    await page.waitForFunction(words => document.activeElement!.textContent!.trim() === words, words);
  };
  await standsAt("Match, Match");
  await named(page, "Next: Finish").press("Enter");
  await standsAt("Match, Finish");
  await named(page, "Save report").press("Enter");
  await standsAt("Nothing was counted. What happened?");
  await page.keyboard.press("Escape");
  await standsAt("Save report");
  await end();
});

/* ---------- when the phone does not store ---------- */

/** From now on every write works until the last moment, and then the whole does not get through. Gives the way back. */
async function breakStorage(page: Page) {
  await page.evaluate(() => {
    const real = IDBTransaction.prototype.commit;
    IDBTransaction.prototype.commit = function () { this.abort(); };
    Object.assign(window, { heal: () => { IDBTransaction.prototype.commit = real; } });
  });
  return () => page.evaluate(() => (window as unknown as { heal(): void }).heal());
}
const NOT_STORED = /^Not stored, because the storage of this phone did not work\. Keep this page open and try again\./;

test("Save never says saved when the phone has not stored it: the form stays open with a sentence, and the next try works", async () => {
  const { page, end, sent } = await openForm(here);
  await tap(page, TELEOP, 4);
  await press(page, "Next: Finish");
  const heal = await breakStorage(page);
  await press(page, "Save report");
  await shows(page, ".problem", NOT_STORED);
  await title(page, "Match, Finish");
  assert.doesNotMatch(await page.locator(".said").innerText(), /Saved/);
  await heal();
  await press(page, "Save report");
  await shows(page, ".said", "Saved on this phone.");
  assert.equal((await sent())[0]!.answers[TELEOP_ID], 4);
  await end();
});

test("a tap that the phone could not store is said, counts on the screen all the same, and is stored with the next try", async () => {
  const { page, end } = await openForm(here), heal = await breakStorage(page);
  await tap(page, TELEOP);
  await shows(page, ".problem", NOT_STORED);
  await undo(page, "Teleop cycles 1");
  await heal();
  await press(page, "Try again");
  await page.locator(".problem").waitFor({ state: "detached" });
  await page.reload();
  await undo(page, "Teleop cycles 1");
  await end();
});

test("a form that was only looked at is left without trouble, also when the phone cannot store that", async () => {
  const { page, end } = await openForm(here), heal = await breakStorage(page), before = here.problems.length;
  await press(page, "Back");
  await title(page, /^Hi, /);
  await page.waitForTimeout(300);
  assert.deepEqual(here.problems.slice(before), []);
  await heal();
  await end();
});

test("a tap right before Back is not lost, however slow the storage of the phone is", async () => {
  const { page, end } = await openForm(here);
  await page.evaluate(() => new Promise<void>(ok => { // keeps the storage busy for half a second
    const asked = indexedDB.open("scouting"), end = performance.now() + 500;
    asked.onsuccess = () => {
      const drawer = asked.result.transaction("reports", "readwrite").objectStore("reports");
      const on = () => { if (performance.now() < end) drawer.count().onsuccess = on; else asked.result.close(); };
      on();
      ok();
    };
  }));
  await tap(page, AUTO);
  await named(page, "Back").click();
  await title(page, /^Hi, /);
  await page.waitForTimeout(1500);
  await press(page, /^My reports/);
  await press(page, "Continue");
  await undo(page, "Auto cycles 1");
  await end();
});

test("Save in a window that is behind does not save an old copy, and offers to open the report again", async () => {
  const { page, end } = await openForm(here), other = await page.context().newPage();
  await tap(page, TELEOP, 1);
  await press(page, "Next: Finish");
  await other.goto(page.url());
  await title(other, "Match, Finish");
  await other.getByRole("textbox", { name: "Comments" }).fill("From the other window");
  await untilTyped(other, "From the other window");
  await press(page, "Save report");
  await shows(page, "dialog", /^This form was changed in another window\. .* Open it again$/);
  await press(page, "Open it again");
  await page.waitForFunction(() => document.querySelector("textarea")?.value === "From the other window");
  await press(page, "Save report");
  await shows(page, ".said", "Saved on this phone.");
  await end();
});
