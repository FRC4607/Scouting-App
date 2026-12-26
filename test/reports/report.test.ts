// One report for an admin: correcting everything about it, putting it back, and what happens when the scout or the signal comes in between.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import type { Report } from "../../src/shared/types.ts";
import { photoFile, writeSafely } from "../../src/server/files.ts";
import { hashOf } from "../../src/shared/text.ts";
import { putAway } from "../help/screens/event.ts";
import { fixAs, lookAgain, openReports, phoneOf } from "../help/screens/reports.ts";
import { AUTO_ID, bumper, DEFENSE_ID, pictures, press, settled, shows, tap, TELEOP_ID, title } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const MORE = "One more, Teleop cycles";
/** Both in one go: a busy computer can need longer for two clicks than the app waits for the next one. */
const tapTwice = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).evaluate(async button => {
  (button as HTMLElement).click();
  await new Promise(requestAnimationFrame);
  (button as HTMLElement).click();
});
/** A question in the form, with what stands below it. */
const question = (id: string) => "[data-question='" + id + "']";
const box = (page: Page) => page.getByRole("textbox", { name: "Teleop cycles", exact: true });
/** Waits until a question with a count reads so: "Teleop cycles 9 Avery said 7 Put back". The number is in a box, and innerText does not see it. */
async function reads(page: Page, id: string, what: RegExp): Promise<void> {
  const text = () => page.locator(question(id)).evaluate((element: HTMLElement) => {
    const [label, ...below] = element.innerText.split("\n").filter(line => line.trim());
    return [label, element.querySelector("input")!.value, ...below].join(" ").replace(/\s+/g, " ").trim();
  });
  for (const end = Date.now() + 60_000; Date.now() < end && !what.test(await text()); await page.waitForTimeout(30));
  assert.match(await text(), what);
}
const saved = (page: Page) => shows(page, ".said", "Saved.");
/** The corrections of a report in the order they came: "team 9971, not 9978". */
const fixes = async ({ id }: Report): Promise<string[]> => (await here.db.query("select * from app.fixes where report = $1 order by place", [id])).map(fix =>
  fix.field.split("_")[0].replace("answers.q", "answer") + " " + JSON.stringify(fix.value) + ", not " + JSON.stringify(fix.was) + (fix.undone ? ", put back" : ""));
const counts = async ({ id }: Report) => (await here.db.query("select counted, asks, answers, sent from app.reports where id = $1", [id]))[0]!;
async function openOne(report: Report, options?: Parameters<typeof here.admin>[0]): Promise<Page> {
  const page = await here.admin(options);
  await openReports(page, here.url, report.id);
  await title(page, /./);
  return page;
}

test("taps that follow each other are one correction, the scout's answer stands below it, and Put back takes it away", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }, { untapped: [AUTO_ID] }), page = await openOne(report);
  await reads(page, AUTO_ID, /^Auto cycles 0 Avery did not tap it$/);
  await tapTwice(page, MORE);
  await reads(page, TELEOP_ID, /^Teleop cycles 9 Avery said 7 Put back$/);
  await saved(page);
  assert.deepEqual(await fixes(report), ["answer 9, not 7"]);
  assert.deepEqual([(await counts(report)).answers[TELEOP_ID], (await counts(report)).sent.answers[TELEOP_ID]], [9, 7]);
  await shows(page, "[aria-label=History]", /^History Sam changed Teleop cycles from 7 to 9, today at .*M\. Avery saved this report, today at .*M\.$/);
  await press(page, "Put back, Teleop cycles");
  await reads(page, TELEOP_ID, /^Teleop cycles 7$/);
  await shows(page, "[aria-label=History]", /from 7 to 9, today at .*M\. It was put back\./);
  assert.deepEqual([await fixes(report), (await counts(report)).answers[TELEOP_ID]], [["answer 9, not 7, put back"], 7]);
  await page.context().close();
});

test("a count can be typed, so that nobody has to tap it up one by one, and what is no count changes nothing", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), page = await openOne(report);
  await box(page).click(); // the old number is picked then, so whatever is typed takes its place
  await page.keyboard.type("27");
  await reads(page, TELEOP_ID, /^Teleop cycles 27 Avery said 7 Put back$/);
  assert.deepEqual(await fixes(report), [], "nothing is sent letter by letter");
  await page.keyboard.press("Enter");
  await saved(page);
  assert.deepEqual(await fixes(report), ["answer 27, not 7"]);
  await box(page).fill("a lot");
  await page.keyboard.press("Tab");
  await reads(page, TELEOP_ID, /^Teleop cycles 27 Avery said 7 Put back$/);
  await tap(page, MORE);
  await reads(page, TELEOP_ID, /^Teleop cycles 28 Avery said 7 Put back$/);
  await saved(page);
  assert.deepEqual(await fixes(report), ["answer 27, not 7", "answer 28, not 7"]);
  await page.context().close();
});

test("a report with the wrong alliance is put right by its seat, and the schedule gives the number", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}, { seat: "blue2" }), page = await openOne(report);
  await press(page, "Change match, robot or event");
  await press(page, /^Red 2/);
  await press(page, "Change to Q9, Red 2, 9978");
  await saved(page);
  assert.deepEqual(await fixes(report), ['seat "red2", not "blue2"']);
  await page.context().close();
});

test("changing the same thing again makes a new correction, and going back to what the scout said undoes all of them", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), page = await openOne(report);
  for (const expected of [["answer 8, not 7"], ["answer 8, not 7", "answer 9, not 7"]]) {
    await tap(page, MORE);
    await saved(page);
    await shows(page, question(TELEOP_ID), /Put back$/);
    assert.deepEqual(await fixes(report), expected);
    await page.reload();
    await title(page, /^Q9/);
  }
  let sent = 0;
  await page.route("**/api/admin/fixes/*", route => (++sent > 1 ? route.abort() : route.continue())); // the signal is gone after the first
  await tapTwice(page, "One less, Teleop cycles");
  await shows(page, ".trouble", /^Not saved\./);
  assert.deepEqual(await fixes(report), ["answer 8, not 7, put back", "answer 9, not 7"]);
  assert.equal((await counts(report)).answers[TELEOP_ID], 9, "until all of them are put back the latest one counts");
  await page.unroute("**/api/admin/fixes/*");
  await press(page, "Try again");
  await shows(page, "[aria-label=History]", /to 9, .*It was put back.*to 8, .*It was put back/);
  assert.deepEqual(await fixes(report), ["answer 8, not 7, put back", "answer 9, not 7, put back"]);
  await page.context().close();
});

test("what is changed while a correction is on its way is not lost, and neither is a text when somebody leaves in the middle of it", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), page = await openOne(report), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/fixes/*", async route => { await slow.promise; await route.continue(); });
  await Promise.all([page.waitForRequest("**/api/admin/fixes/*"), tap(page, MORE)]);
  await tap(page, MORE);
  slow.resolve();
  await shows(page, "[aria-label=History]", /from 7 to 9, .* from 7 to 8/);
  await reads(page, TELEOP_ID, /^Teleop cycles 9 Avery said 7 Put back$/);
  assert.deepEqual(await fixes(report), ["answer 8, not 7", "answer 9, not 7"]);
  await press(page, "Back to all reports");
  await page.locator("li a").first().click();
  await page.getByRole("textbox", { name: "Comments" }).waitFor();
  await settled(page); // the title takes the keyboard first
  await page.getByRole("textbox", { name: "Comments" }).pressSequentially("Fast");
  await Promise.all([page.waitForResponse("**/api/admin/fixes/*"), page.goBack()]);
  await title(page, "Reports");
  assert.equal((await fixes(report)).at(-1), 'answer "Fast", not null');
  await page.context().close();
});

test("what is typed is stored when the box is left, and what does not fit is not stored at all", async () => {
  const report = await (await phoneOf(here, "Noa")).save({ height: 28, shoot_notes: "Slow" }, { match: null, seat: null, team: "9971" }, "pit"), page = await openOne(report);
  const notes = page.getByRole("textbox", { name: "Shooter notes" }), height = page.getByRole("textbox", { name: /^Robot height/ });
  await notes.fill("Slow but accurate");
  await page.waitForTimeout(1200);
  assert.deepEqual(await fixes(report), []);
  await notes.press("Tab");
  await saved(page);
  assert.deepEqual(await fixes(report), ['answer "Slow but accurate", not "Slow"']);
  await height.fill("about 30");
  await height.press("Tab");
  await shows(page, "[data-question]:has([aria-label^='Robot height'])", /Must be a number\. Not saved\. Noa said 28 in Put back$/);
  await page.waitForTimeout(1200);
  assert.equal((await fixes(report)).length, 1);
  await height.fill("30");
  await height.press("Enter");
  await shows(page, "[aria-label=History]", /^History Sam changed Robot height from 28 in to 30 in/);
  assert.equal((await fixes(report)).at(-1), "answer 30, not 28");
  await page.context().close();
});

test("a correction that the scout has contradicted waits for a decision: keep it, or take what the scout says now", async () => {
  const avery = await phoneOf(here, "Avery"), report = await avery.save({ teleop_cycles: 7 }), page = await openOne(report), needsLook = "[aria-label='Needs a look']";
  await fixAs(page, report, `answers.${TELEOP_ID}`, 8, 7);
  const second = await avery.correct(report, { teleop_cycles: 9 });
  await lookAgain(page);
  await shows(page, needsLook, "Needs a look Avery has changed Teleop cycles to 9 after it was corrected to 8. Keep 8 Take 9");
  await press(page, "Keep 8, Teleop cycles");
  await shows(page, "[aria-label=History]", /^History Sam changed Teleop cycles from 9 to 8/);
  assert.equal(await page.locator(needsLook).count(), 0);
  assert.deepEqual([(await counts(report)).asks, (await counts(report)).answers[TELEOP_ID]], [[], 8]);
  await avery.correct(second, { teleop_cycles: 10 });
  await lookAgain(page);
  await press(page, "Take 10, Teleop cycles");
  await reads(page, TELEOP_ID, /^Teleop cycles 10$/);
  await saved(page);
  assert.deepEqual([(await counts(report)).asks, (await counts(report)).answers[TELEOP_ID]], [[], 10]);
  assert.deepEqual(await fixes(report), ["answer 8, not 7, put back", "answer 8, not 9, put back"]);
  await page.context().close();
});

test("a scout who sends the report again while an admin has it open is not overwritten without a word", async () => {
  const avery = await phoneOf(here, "Avery"), report = await avery.save({ teleop_cycles: 7 }), page = await openOne(report);
  await avery.correct(report, { teleop_cycles: 9, comments: "Fast" });
  await tap(page, MORE);
  await shows(page, "[aria-label='Needs a look']", /Avery has changed Teleop cycles to 9 after it was corrected to 8\./);
  assert.equal(await page.getByRole("textbox", { name: "Comments" }).inputValue(), "Fast");
  await page.context().close();
});

test("a wrong robot, match or event is corrected as a scout does it, and each of them can be put back", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}), page = await openOne(report);
  await press(page, "Change match, robot or event");
  await page.fill("[name=team]", "9971");
  await press(page, "Change to Q9, Red 2, 9971");
  await bumper(page, /9971 Schedule says 9978 Gear Grinders Q9 Red 2/);
  await shows(page, "[aria-label='About this report']", /Avery said 9978 Put back/);
  await saved(page);
  assert.deepEqual(await fixes(report), ['team "9971", not "9978"']);
  await press(page, "Change match, robot or event");
  await page.locator("[name=event]").selectOption({ label: "Practice" });
  await page.fill("[name=match]", "Q12");
  await press(page, "Change to Q12, Red 2, 9971");
  await shows(page, "[aria-label='About this report']", /^Avery saved this Match report today at \S+ [AP]M\. It belongs to Practice\. .*Avery saved it in Demo event Put back Avery said Q9, Red 2, 9978 Put back/);
  await shows(page, "[aria-label=History]", /Sam changed the match from Q9 to Q12, .* Sam changed the event from Demo event to Practice/);
  await press(page, "Put back, Avery saved it in Demo event");
  await press(page, "Put back, Avery said Q9, Red 2, 9978");
  await bumper(page, /^Team 9978 Static Shock Q9 Red 2$/);
  await page.waitForFunction(() => document.querySelectorAll("[aria-label=History] li").length === 4);
  assert.ok((await fixes(report)).every(fix => fix.endsWith("put back")));
  await page.context().close();
});

test("another robot is one correction in one line, and one Put back gives the report its seat and its number again", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}), page = await openOne(report);
  await press(page, "Change match, robot or event");
  await press(page, /^Red 3/);
  await press(page, /^Change to Q9, Red 3/);
  await saved(page);
  const place = async () => (await here.db.query("select match, seat, team from app.reports where id = $1", [report.id]))[0];
  assert.deepEqual(await place(), { match: "qm9", seat: "red3", team: "9983" });
  assert.equal(await page.getByRole("button", { name: /^Put back/ }).count(), 1);
  await press(page, "Put back, Avery said Q9, Red 2, 9978");
  await shows(page, "[aria-label=History]", /to 9983, .*It was put back.* to Red 3, .*It was put back|to Red 3, .*It was put back.* to 9983, .*It was put back/);
  assert.deepEqual(await place(), { match: "qm9", seat: "red2", team: "9978" });
  await page.context().close();
});

test("when only the event was wrong, the match and the team stay, also when this device does not have the schedule of the other event", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}), page = await openOne(report);
  await press(page, "Change match, robot or event");
  await page.locator("[name=event]").selectOption({ label: "Practice" });
  assert.deepEqual([await page.inputValue("[name=match]"), await page.inputValue("[name=team]")], ["Q9", "9978"]);
  await press(page, "Blue 1");
  assert.equal(await page.inputValue("[name=team]"), "", "another robot has another number");
  await press(page, "Red 2");
  await page.fill("[name=team]", "9978");
  await press(page, "Change to Q9, Red 2, 9978");
  await saved(page);
  assert.deepEqual(await fixes(report), ['event "practice", not "2027demo"']);
  await page.context().close();
});

test("a phone whose clock is a day ahead changes nothing: the times are those of the server, and a correction stands above what it corrects", async () => {
  const jonah = await phoneOf(here, "Jonah"), late = new Date(Date.now() + 26 * 60 * 60_000).toISOString();
  const report = jonah.report({ teleop_cycles: 3 }, { savedAt: late }), page = await here.admin();
  await jonah.call("PUT", "/api/reports/" + report.id, { report, hash: await hashOf(report), clock: late });
  await fixAs(page, report, `answers.${TELEOP_ID}`, 9, 3);
  await openReports(page, here.url, report.id);
  await shows(page, "[aria-label='About this report']", /^Jonah saved this Match report today at /);
  await shows(page, "[aria-label=History]", /^History Sam changed Teleop cycles from 3 to 9, today at .*M\. Jonah saved this report, today at .*M\.$/);
  await page.context().close();
});

test("a robot that did not play has only what was written about it, and it can have played after all", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 3, comments: "Never moved" }), page = await openOne(report);
  await press(page, "It did not play");
  await shows(page, ".form", /^This robot did not play\. Nothing counts for it in this match\. Finish Comments$/);
  assert.equal(await page.getByRole("textbox", { name: "Comments" }).inputValue(), "Never moved");
  await shows(page, "[aria-label='About this report']", /Avery said that it played Put back/);
  await saved(page);
  assert.deepEqual(await fixes(report), ['outcome "no_show", not "played"']);
  await press(page, "It played after all");
  await reads(page, TELEOP_ID, /^Teleop cycles 3$/);
  await shows(page, "[aria-label=History]", /Sam said that it did not play, .*It was put back/);
  await page.context().close();
});

test("a report is left out and counted again, also one that its scout has taken back", async () => {
  const avery = await phoneOf(here, "Avery"), report = await avery.save({}), page = await openOne(report), about = "[aria-label='About this report']";
  await press(page, "Leave this report out");
  await shows(page, about, /^This report does not count\. An admin has left it out\. /);
  await saved(page);
  assert.equal((await counts(report)).counted, false);
  await press(page, "Count it again");
  await shows(page, "[aria-label=History]", /Sam left this report out, .*It was put back/);
  assert.equal((await counts(report)).counted, true);

  await avery.correct(report, {}, { takenBack: true });
  await lookAgain(page);
  await shows(page, about, /^This report does not count\. Avery has taken it back\. /);
  await press(page, "Count it again");
  await shows(page, "[aria-label=History]", /^History Sam counted this report again/);
  assert.equal((await counts(report)).counted, true);
  await press(page, "Leave this report out");
  await shows(page, about, /^This report does not count\. Avery has taken it back\. /);
  await shows(page, "[aria-label=History]", /Sam counted this report again, .*It was put back/);
  assert.equal((await counts(report)).counted, false);
  await page.context().close();
});

test("without signal nothing is lost on the screen, it says that nothing is saved, and the correction goes out when the signal is back", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), page = await openOne(report);
  await tap(page, "One more, Auto cycles");
  await saved(page);
  await page.context().setOffline(true);
  await tap(page, MORE);
  await shows(page, ".trouble", "Not saved. The server does not answer. Check the signal and try again. Try again");
  assert.equal(await page.locator(".said").innerText(), "", "nothing says that it is saved");
  await reads(page, TELEOP_ID, /^Teleop cycles 8 Avery said 7 Put back$/);
  await press(page, "Try again");
  await shows(page, ".trouble", /^Not saved\./);
  assert.deepEqual(await fixes(report), ["answer 1, not 0"]);
  await page.context().setOffline(false);
  await saved(page);
  assert.equal(await page.locator(".trouble").count(), 0);
  assert.deepEqual(await fixes(report), ["answer 1, not 0", "answer 8, not 7"]);

  await page.context().setOffline(true);
  // At once, and without the focus on the button, as in Safari. So nobody leaves a box, and nothing has been sent yet.
  await page.evaluate(more => {
    for (const place of ["[aria-label='" + more + "']", ".bumper a"]) document.querySelector<HTMLElement>(place)!.click();
  }, MORE);
  await shows(page, ".said", "Your last change to Q9, Red 2, 9978 was not saved. The server does not answer. Check the signal and try again.");
  await page.context().close();
});

test("the extra button and a ranking are corrected like any other answer", async () => {
  const theo = await phoneOf(here, "Theo"), report = await theo.save({ defense_rank: 4 }), page = await openOne(report);
  await press(page, "No defense, Defense rank");
  await shows(page, question(DEFENSE_ID), /Theo said 4 Put back$/);
  await saved(page);
  assert.deepEqual(await fixes(report), ['answer "na", not 4']);

  const ranking = await theo.save({ red: { 9973: { place: 1 }, 9978: { place: 2 } } }, { seat: null, team: null }, "ranking");
  await openReports(page, here.url, ranking.id);
  await press(page, "1st, 9978");
  await press(page, "3rd, 9983");
  await shows(page, "[aria-label=History]", /^History Sam changed Red alliance from 1: 9973; 2: 9978 to 1: 9973; 1: 9978; 3: 9983, today/);
  await shows(page, "[data-question]:has(.plate.red)", /Theo said 1: 9973; 2: 9978 Put back$/);
  await page.context().close();
});

test("photos can be looked at and taken out, but not taken, and one that is still on a phone says so", async () => {
  const noa = await phoneOf(here, "Noa"), page = await here.admin(), [picture] = await pictures(page, 1, 800, 600);
  const [sent, away] = [crypto.randomUUID(), crypto.randomUUID()] as const;
  const report = await noa.save({ pic_intake: [sent, away] }, { match: null, seat: null, team: "9971" }, "pit");
  await writeSafely(photoFile(here.data, sent), picture!.buffer); // the other one has not come yet
  await openReports(page, here.url, report.id);
  await page.getByRole("group", { name: "Intake", exact: true }).last().scrollIntoViewIfNeeded(); // a picture waits for somebody to come
  const intake = "[data-question]:has(img[alt='photo 1, Intake'])", { width } = (await page.locator(intake + " img").boundingBox())!;
  assert.ok(width > 300, "as wide as the screen, although the form shows it small: " + width);
  await shows(page, intake, /^Intake This photo is not on this phone\.$/);
  assert.equal(await page.locator(".take:visible, .choose:visible").count(), 0);
  await press(page, "Remove photo 2, Intake");
  await press(page, "Remove");
  assert.equal(await page.locator(intake + " .question").evaluate(place => place === document.activeElement), true, "the button is gone, and the keyboard has a new place");
  await shows(page, intake, /^Intake Noa took 2 photos Put back$/);
  await saved(page);
  await press(page, "Put back, Intake");
  await shows(page, intake, /^Intake This photo is not on this phone\.$/);
  await page.context().close();
});

test("a photo that is still on its way has as much room as it needs, so nothing moves under a finger when it comes", async () => {
  const noa = await phoneOf(here, "Noa"), page = await here.admin({ viewport: { width: 844, height: 390 } }), [picture] = await pictures(page, 1, 800, 600);
  const id = crypto.randomUUID(), slow = Promise.withResolvers<void>(), place = page.locator("[data-question] figure");
  const report = await noa.save({ pic_intake: [id] }, { match: null, seat: null, team: "9971" }, "pit");
  await writeSafely(photoFile(here.data, id), picture!.buffer);
  await page.route("**/api/photos/*", async route => { await slow.promise; await route.continue(); });
  await openReports(page, here.url, report.id);
  await place.scrollIntoViewIfNeeded();
  const before = (await place.boundingBox())!.height;
  slow.resolve();
  await place.locator("img").waitFor();
  assert.equal((await place.boundingBox())!.height, before);
  await page.context().close();
});

test("a report whose form the server has lost says so, and everything around its answers can still be corrected", async () => {
  const mia = await phoneOf(here, "Mia"), plain = mia.report({ teleop_cycles: 4 });
  const other = await mia.send({ ...plain, version: "v_lost", answers: { ...plain.answers, q_climbs_new: 3 } });
  const page = await openOne(other), needsLook = "[aria-label='Needs a look']";
  await shows(page, needsLook, /The server has lost the version of the form .* in version 1\. 1 answer: This question is not on that version of the form\.$/);
  await reads(page, TELEOP_ID, /^Teleop cycles 4$/);

  const none = await mia.send({ ...plain, id: crypto.randomUUID(), form: "d_unknown", version: "v_unknown" });
  await openReports(page, here.url, none.id);
  await shows(page, needsLook, /^Needs a look The server does not have the form of this report, .* brings it back by itself, or it waits in Setup under Safety\. 6 answers: /);
  assert.equal(await page.locator("[data-question]").count(), 0);
  await press(page, "Leave this report out");
  await saved(page);
  assert.deepEqual(await fixes(none), ["counted false, not true"]);
  await openReports(page, here.url);
  await shows(page, "li:has([href$='" + none.id + "'])", /^Q9 Red 2 9978 Static Shock, Unknown form Mia .* 6 answers do not fit, left out$/);
  await page.context().close();
});

test("a form that this app cannot draw yet is not drawn, and says what helps", async () => {
  const mia = await phoneOf(here, "Mia"), page = await here.admin();
  await here.db.query(`insert into app.design_versions (id, design, number, doc, hash, needs, note, by)
    select 'v_newer', design, 99, replace(doc::text, '"type": "rating"', '"type": "hologram"')::jsonb, 'x', '["hologram"]', '', 'Sam' from app.design_versions where doc->>'title' = 'Match'`);
  await openReports(page, here.url, (await mia.save({}, { version: "v_newer" })).id);
  await shows(page, "[aria-label='Needs a look']", /This form needs a newer version of the app\. Go to Scout and update it\.$/);
  assert.equal(await page.locator("[data-question]").count(), 0);
  await page.context().close();
});

test("a report on a form that was taken off the phones keeps its name and its questions", async () => {
  const report = await (await phoneOf(here, "Noa")).save({ spare_parts: true }, { match: null, seat: null, team: "9971" }, "pit"), page = await here.admin();
  await putAway(here, "pit");
  await openReports(page, here.url);
  await shows(page, "li", /^Pit 9971 Gear Grinders Noa/);
  await page.locator("li a").first().click();
  await press(page, "No, Spare parts");
  await saved(page);
  assert.deepEqual(await fixes(report), ["answer false, not true"]);
  await page.context().close();
});

test("two admins in the same report see what the other one does, and the latest correction counts", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), sam = await openOne(report), priya = await openOne(report, { name: "Priya" });
  await tap(sam, MORE);
  await saved(sam);
  await lookAgain(priya);
  await reads(priya, TELEOP_ID, /^Teleop cycles 8 Avery said 7 Put back$/);
  await tap(priya, MORE);
  await saved(priya);
  await lookAgain(sam);
  await shows(sam, "[aria-label=History]", /^History Priya changed Teleop cycles from 7 to 9, .* Sam changed Teleop cycles from 7 to 8/);
  await press(sam, "Put back, Teleop cycles");
  await lookAgain(priya);
  await reads(priya, TELEOP_ID, /^Teleop cycles (7|9 Avery said 7 Put back)$/);
  await shows(sam, "[aria-label=History]", /to 9, .*put back.* to 8, .*put back/);
  assert.equal((await counts(report)).answers[TELEOP_ID], 7);
  for (const page of [sam, priya]) await page.context().close();
});

test("a report that is not there says so where it would be, and leads back to the list", async () => {
  const page = await here.admin();
  await openReports(page, here.url, crypto.randomUUID());
  await shows(page, "main", "Report This report is not on the server. Try again All reports");
  assert.ok((await page.getByText("This report is not on the server.").boundingBox())!.y < 844 / 3, "in the upper third of the screen");
  await press(page, "All reports");
  await title(page, "Reports");
  await page.context().close();
});

test("a correction that is saved late says nothing on a form, where it would sound as if that one were saved", async () => {
  const report = await (await phoneOf(here, "Avery")).save({ teleop_cycles: 7 }), page = await openOne(report), slow = Promise.withResolvers<void>();
  await page.route("**/api/admin/fixes/*", async route => { await slow.promise; await route.continue(); });
  await tap(page, MORE);
  await press(page, "Scout");
  await press(page, /^Q9 /);
  await bumper(page, /Q9 Blue 3/);
  await Promise.all([page.waitForResponse("**/api/admin/reports/" + report.id), slow.resolve()]);
  await page.waitForTimeout(300);
  assert.deepEqual([await fixes(report), await page.locator(".said").innerText()], [["answer 8, not 7"], ""]);
  await page.context().close();
});

test("a report that comes late takes the keyboard from nobody who is at work on another screen by then", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}), page = await here.admin(), slow = Promise.withResolvers<void>(), asked = "**/api/admin/reports/" + report.id;
  await openReports(page, here.url);
  await page.route(asked, async route => { await slow.promise; await route.continue(); });
  await page.locator("li a").first().click();
  await shows(page, "main", /Asking the server/);
  await press(page, "My reports");
  await press(page, "Change name");
  await Promise.all([page.waitForResponse(asked), slow.resolve()]);
  await page.waitForTimeout(700); // it would rest and go to the title now
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("name")), "name");
  await page.context().close();
});

test("Try again gives the focus to the title when it has worked, in the list and in a report", async () => {
  const report = await (await phoneOf(here, "Avery")).save({}), page = await here.admin(), asked = "**/api/admin/reports**";
  const fails = () => page.route(asked, route => route.abort()), tryAgain = async (words: RegExp) => {
    await page.getByRole("button", { name: "Try again" }).waitFor();
    await settled(page);
    await page.unroute(asked);
    await page.getByRole("button", { name: "Try again" }).focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(words => document.activeElement!.matches("h1") && new RegExp(words).test(document.activeElement!.textContent!), words.source);
  };
  await fails();
  await openReports(page, here.url);
  await tryAgain(/^Reports$/);
  await fails();
  await openReports(page, here.url, report.id);
  await tryAgain(/^Q9, Red 2, 9978$/);
  await fails();
  await lookAgain(page);
  await tryAgain(/^Q9, Red 2, 9978$/);
  await page.context().close();
});

test("after everything that takes away its own button, the keyboard has a place to stand", async () => {
  const avery = await phoneOf(here, "Avery"), report = await avery.save({ teleop_cycles: 7, driver_rank: 9 }), page = await openOne(report);
  await fixAs(page, report, `answers.${TELEOP_ID}`, 8, 7);
  await avery.correct(report, { teleop_cycles: 9 });
  await lookAgain(page);
  const pressKey = async (name: string) => {
    await page.getByRole("button", { name, exact: true }).waitFor();
    await settled(page); // nothing can be pressed for a moment after each of these
    await page.getByRole("button", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };
  const standsAt = (words: RegExp) => page.waitForFunction(words => {
    const { activeElement: place } = document;
    return place !== document.body && new RegExp(words).test(place!.textContent!.trim());
  }, words.source, { timeout: 5000 });
  await page.getByRole("button", { name: "Keep 8, Teleop cycles" }).waitFor();
  await pressKey("Keep 8, Teleop cycles");
  await standsAt(/^Q9, Red 2/);
  await pressKey("Put back, Teleop cycles");
  await standsAt(/^Teleop cycles/);
  await pressKey("Correct it, Driver rank");
  await standsAt(/^Driver rank/);
  await pressKey("Change match, robot or event");
  await standsAt(/^What is this report about\?/);
  await page.fill("[name=team]", "9971");
  await pressKey("Change to Q9, Red 2, 9971");
  await standsAt(/^Change match, robot or event/);
  await pressKey("Put back, Avery said 9978");
  await standsAt(/^Q9, Red 2/);
  await page.context().close();
});
