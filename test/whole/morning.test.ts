// The morning of an event, from the first start of the server to the tables: one laptop, six phones, and everything that goes wrong on such a day.
// Every step goes on where the one before has stopped. In the end every report and every photo is there once, with every number as it was entered.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join as pathOf } from "node:path";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { SEATS, seatName } from "../../src/shared/schedule.ts";
import type { FormDoc, Seat } from "../../src/shared/types.ts";
import { makeDump } from "../../src/server/backup/dumps.ts";
import { runCommand } from "../../src/server/cli.ts";
import { readConfig } from "../../src/server/config.ts";
import { updateViews } from "../../src/server/db/views.ts";
import { fingerprint } from "../../src/server/signin.ts";
import { standIn } from "../help/backup.ts";
import { killablePhone, LAPTOP, stage } from "../help/screens/stage.ts";
import { chipSays, choose, join, lookAtServer, named, open, pictures, press, shows, title } from "../help/screens/scout.ts";
import { untilStored, untilTyped } from "../help/screens/storage.ts";
import {
  csvRow, enter, enterCounts, enterRest, EVENT, fieldsOf, firstDay, inOrder, MATCHES, scheduleText, SCOUTS, teamAt, teamsText, toldAbout,
  viewRow, type Told,
} from "../help/told.ts";

const here = stage({ port: 5381, begin: "first start" }), averysPhone = killablePhone(here.problems);
after(() => assert.deepEqual(here.problems, []));

let laptop: Page, code = "", key = "";
const phones = {} as Record<Seat, Page>;
const { red1: jonah, red2: avery, red3: priya, blue1: mia, blue2: theo, blue3: noa } = Object.fromEntries(SEATS.map(seat => [seat, seat])) as Record<Seat, Seat>;
const truth: Told[] = []; // about every robot in every match
const photosTaken: Record<string, number> = {}; // by team

let isBroken = false;
/** When one step fails, the ones after it have nothing to go on with. */
const step = (what: string, work: () => Promise<void>) => test(what, async t => {
  if (isBroken) return t.skip("a step before this one has failed");
  isBroken = true;
  await work();
  isBroken = false;
});

const everybody = (work: (seat: Seat) => Promise<void>, seats = SEATS) => Promise.all(seats.map(work));
/** One robot in one match, from Start scouting to Save. */
async function scout(seat: Seat, match: number, more: Partial<Told> = {}): Promise<void> {
  const told = { ...toldAbout(match, seat), ...more };
  truth.push(told);
  await press(phones[seat], "Start scouting");
  await shows(phones[seat], ".rests > .bumper", new RegExp(told.team + ".* Q" + match + " " + seatName(seat)));
  await enter(phones[seat], told);
  await shows(phones[seat], ".said", /^Saved on this phone\./);
}
const signal = (seat: Seat, isThere: boolean) => phones[seat].context().setOffline(!isThere);
/** Answers a question on the Setup screen. A tap right after it came up would count as the second half of a double tap. */
async function sayYes(words: string): Promise<void> {
  await laptop.waitForTimeout(550);
  await named(laptop, words).click();
}
const onServer = async (table: "reports" | "photos") => Number((await here.db.query("select count(*) as n from app." + table))[0]!.n);
/** Waits until the server has this many again. */
async function untilServerHas(table: "reports" | "photos", count: number): Promise<void> {
  for (const end = Date.now() + 60_000; (await onServer(table)) !== count; await new Promise(done => setTimeout(done, 50)))
    assert.ok(Date.now() < end, "the server still lacks some of the " + table);
}

/** A command for the terminal of the server. Gives the lines that it prints. */
async function command(...words: string[]): Promise<string[]> {
  const printed: string[] = [], env = { DATABASE_URL: "postgres://nobody@localhost/unused", PUBLIC_URL: here.url, DATA_DIR: here.data };
  await runCommand(words, {
    db: here.db, config: readConfig(env, false), run: standIn(here.db), tba: { base: "", key: null }, print: text => void printed.push(text),
  });
  return printed;
}

/* ---------- before the first match ---------- */

step("after the very first start, a command on the server prints the link for the first admin", async () => {
  const [link] = await command("admin", "Sam");
  laptop = await here.phone(LAPTOP);
  await open(laptop, link!);
  await laptop.fill("[name=name]", "Sam");
  await press(laptop, "Join");
  await press(laptop, "Go to Setup");
  await laptop.getByText("Practice is active, and it is only for practice.").waitFor();
});

step("the admin types the event by hand, makes it the active one and says who watches which robot", async () => {
  await press(laptop, "Type a new event by hand");
  await laptop.getByRole("textbox", { name: "Name", exact: true }).fill(EVENT);
  await laptop.getByLabel("First day").fill(firstDay());
  await laptop.getByLabel("Last day").fill(firstDay());
  await laptop.getByRole("textbox", { name: "Teams", exact: true }).fill(teamsText);
  await laptop.getByRole("textbox", { name: "Schedule", exact: true }).fill(scheduleText);
  await laptop.getByText(/6 matches, from Q1 on .* at 9:00 AM to Q6 on .* at 9:50 AM\./).waitFor();
  await press(laptop, "Save");
  await laptop.getByText(EVENT + " is saved.").waitFor();
  await press(laptop, "Use this event " + EVENT);
  await sayYes("Switch to " + EVENT);
  await laptop.getByText(EVENT + " is active now.").waitFor();
  key = (await here.db.query("select value from app.settings where key = 'event'"))[0]!.value;

  for (const seat of SEATS) await laptop.getByLabel(seatName(seat), { exact: true }).fill(SCOUTS[seat]);
  await press(laptop, "Save names");
  await laptop.getByText("Saved. Phones with signal have it within five minutes.").waitFor();
  code = await laptop.locator(".code").innerText();
});

step("six scouts join with the code, and every phone opens on its robot in the first match", async () => {
  await everybody(async seat => {
    phones[seat] = seat === avery ? await averysPhone.start() : await here.phone();
    await join(phones[seat], here.url, SCOUTS[seat], code);
    await shows(phones[seat], "[aria-label='Next match']", new RegExp("^You watch " + seatName(seat) + ".* " + teamAt(1, seat) + " .* Q1 "));
  });
});

/* ---------- the matches ---------- */

step("a match with signal: all six reports are on the server a moment later", async () => {
  await everybody(seat => scout(seat, 1));
  await everybody(seat => chipSays(phones[seat], "All sent"));
  assert.equal(await onServer("reports"), 6);
});

step("a match without signal for two of them, and a robot that did not play", async () => {
  await signal(jonah, false);
  await signal(avery, false);
  await everybody(seat => scout(seat, 2, { played: seat !== noa }));
  for (const seat of [jonah, avery]) await chipSays(phones[seat], "1 waiting");
  await everybody(seat => chipSays(phones[seat], "All sent"), [priya, mia, theo, noa]);
  assert.equal(await onServer("reports"), 10);
});

step("a phone dies in the middle of a match without signal, and the form is open again as it was", async () => {
  const told = toldAbout(3, avery);
  truth.push(told);
  await press(phones[avery], "Start scouting");
  await enterCounts(phones[avery], told);
  await press(phones[avery], "Next: Finish");
  await enterRest(phones[avery], { ...told, comments: "Half a sen" });
  await untilTyped(phones[avery], "Half a sen");
  await averysPhone.kill();

  phones[avery] = await averysPhone.start();
  await signal(avery, false);
  await open(phones[avery], here.url);
  await title(phones[avery], "Match, Finish");
  await shows(phones[avery], ".rests > .bumper", new RegExp(told.team + ".* Q3 Red 2"));
  assert.equal(await phones[avery].getByRole("textbox", { name: "Comments" }).inputValue(), "Half a sen");
  await phones[avery].getByRole("textbox", { name: "Comments" }).fill(told.comments);
  await press(phones[avery], "Save report");
  await everybody(seat => scout(seat, 3), [jonah, priya, mia, theo, noa]);
  await chipSays(phones[avery], "2 waiting");

  for (const seat of [jonah, avery]) await signal(seat, true);
  await everybody(seat => chipSays(phones[seat], "All sent"));
  assert.equal(await onServer("reports"), 18);
});

/* ---------- the pits ---------- */

let backup = "";
step("the server saves its database, as it does soon after every publish", async () => {
  backup = await makeDump({ address: "", data: here.data, run: standIn(here.db) }, "scouting-in-the-morning.dump");
});

/** Fills in a pit report with this many photos for the first questions. */
async function visitPit(seat: Seat, team: string, photos: number[]): Promise<void> {
  const page = phones[seat], files = await pictures(page, photos.reduce((a, b) => a + b, 0), 1600, 1200), questions = ["Whole robot", "Drivetrain", "Intake"];
  await press(page, "Pits");
  await press(page, new RegExp("^" + team + " .*, to do$"));
  await press(page, "Python, Programming language");
  await page.getByRole("textbox", { name: "Robot height, in" }).fill("27.5");
  await press(page, "Photos");
  for (const [n, count] of photos.entries()) await choose(page, questions[n]!, files.splice(0, count));
  await press(page, "Save report");
  await shows(page, ".said", /^Saved on this phone\./);
  photosTaken[team] = photos.reduce((a, b) => a + b, 0);
}

step("two pits with photos, one of them without signal, and the others see which team is done", async () => {
  await signal(theo, false);
  await Promise.all([visitPit(mia, "9981", [2, 1]), visitPit(theo, "9982", [1, 1, 1])]);
  await chipSays(phones[theo], "4 waiting");
  await signal(theo, true);
  await everybody(seat => chipSays(phones[seat], "All sent"), [mia, theo]);
  await lookAtServer(phones[noa]);
  await press(phones[noa], "Pits");
  await shows(phones[noa], ".screen-body > .words", "2 of 12 done, 2 on other phones. Tap a team to start.");
  for (const seat of [mia, theo, noa]) await press(phones[seat], "Scout");
});

/* ---------- the server and the forms change ---------- */

step("a form gets a new question from a file while a report is open: that one ends as it began, the next ones have the question", async () => {
  await press(phones[priya], "Start scouting");
  const told = toldAbout(4, priya);
  truth.push(told);
  await phones[priya].getByRole("button", { name: "Teleop cycles, add one" }).click();

  const [download] = await Promise.all([laptop.waitForEvent("download"), named(laptop, "Download file, Match").click()]);
  const file = JSON.parse(readFileSync(await download.path(), "utf8")) as { doc: FormDoc };
  file.doc.pages[0]!.items.push({ id: "q_climbs_2027", type: "counter", label: "Climbs", width: "full", set: {} });
  const changed = { name: "match.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) };
  await laptop.getByLabel("Publish from a file, Match", { exact: true }).setInputFiles(changed);
  await press(laptop, "Publish version 2");
  await laptop.getByText("Version 2 is live.").waitFor();

  await everybody(async seat => {
    await lookAtServer(phones[seat]);
    await untilStored(phones[seat], ({ forms }) => forms.match === 2);
  });
  assert.equal(await phones[priya].getByText("Climbs").count(), 0);
  await enterCounts(phones[priya], { ...told, teleop: told.teleop - 1 });
  await press(phones[priya], "Next: Finish");
  await enterRest(phones[priya], told);
  await press(phones[priya], "Save report");
  await everybody(seat => scout(seat, 4, { version: 2, climbs: SEATS.indexOf(seat) % 3 }), [jonah, avery, mia, theo, noa]);
  await everybody(seat => chipSays(phones[seat], "All sent"));
});

step("a scout corrects a report, and another one finds a robot with another number on its bumper", async () => {
  const wrong = truth.find(told => told.match === 1 && told.seat === jonah)!;
  await press(phones[jonah], /^My reports/);
  await press(phones[jonah], /^Q1 Red 1/);
  await press(phones[jonah], "Correct this report");
  await phones[jonah].getByRole("button", { name: "Teleop cycles, add one" }).click();
  wrong.teleop++;
  await press(phones[jonah], "Next: Finish");
  await press(phones[jonah], "Save change");
  await press(phones[jonah], "Scout");

  const told: Told = { ...toldAbout(5, theo), team: "9980B", version: 2, climbs: 1 };
  truth.push(told);
  await press(phones[theo], "Start scouting");
  await press(phones[theo], "Change match or robot");
  await phones[theo].fill("[name=team]", "9980b");
  await press(phones[theo], "Change to Q5, Blue 2, 9980B");
  await shows(phones[theo], ".rests > .bumper", /9980B Schedule says 9973 Q5 Blue 2/);
  await enter(phones[theo], told);
  await everybody(seat => chipSays(phones[seat], "All sent"), [jonah, theo]);
});

step("a phone that an admin has removed goes on saving, and sends it all after it has joined again", async () => {
  await lookAtServer(laptop);
  await press(laptop, "Remove " + SCOUTS[noa]);
  await sayYes("Remove " + SCOUTS[noa]);
  await laptop.getByText(SCOUTS[noa] + " is off the list.").waitFor();
  const before = await onServer("reports");
  await scout(noa, 5, { version: 2, climbs: 2 });
  await chipSays(phones[noa], "Join again to send");
  assert.equal(await onServer("reports"), before);
  await press(phones[noa], /^My reports/);
  await phones[noa].fill("[name=code]", code.toLowerCase());
  await press(phones[noa], "Join again");
  await chipSays(phones[noa], "All sent");
  assert.equal(await onServer("reports"), before + 1);
  await press(phones[noa], "Scout");
});

step("a new version of the app waits until the open form is saved, and starts with one tap", async () => {
  const release = () => phones[mia].evaluate(() => document.querySelector<HTMLMetaElement>("meta[name=release]")?.content ?? "first");
  const told: Told = { ...toldAbout(5, mia), version: 2, climbs: 0 };
  truth.push(told);
  await phones[mia].reload(); // from here on the page belongs to the service worker, as every day after the first
  await press(phones[mia], "Start scouting");
  await enterCounts(phones[mia], told);
  await here.release("second");
  await phones[mia].evaluate(() => { document.dispatchEvent(new Event("visibilitychange")); }); // she looks at another app and comes back
  await phones[mia].waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting);
  assert.equal(await release(), "first");
  await press(phones[mia], "Next: Finish");
  await enterRest(phones[mia], told);
  await press(phones[mia], "Save report");
  await named(phones[mia], "Update now").click();
  await phones[mia].waitForFunction(() => document.querySelector<HTMLMetaElement>("meta[name=release]")?.content === "second");
  await chipSays(phones[mia], "All sent");
});

step("the server stands still during a whole match, and nobody has to do anything about it", async () => {
  await here.goDown();
  await everybody(seat => scout(seat, 5, { version: 2, climbs: 1 }), [jonah, avery, priya]);
  await everybody(seat => scout(seat, 6, { version: 2, climbs: SEATS.indexOf(seat) % 2 }));
  await everybody(seat => chipSays(phones[seat], [jonah, avery, priya].includes(seat) ? "2 waiting" : "1 waiting"));
  await here.comeBack();
  await everybody(async seat => {
    await lookAtServer(phones[seat]);
    await chipSays(phones[seat], "All sent");
  });
});

step("the backup from the morning is put back at noon, and the phones bring everything that has happened since", async () => {
  const [said] = await command("restore", backup);
  assert.match(said!, /^The backup is back\. It has 18 reports, the last one from /);
  await everybody(seat => lookAtServer(phones[seat]));
  await untilServerHas("reports", truth.length + 2);
  await untilServerHas("photos", 6);
  await everybody(seat => chipSays(phones[seat], "All sent"));
  // The new version of the form comes back with the reports that need it. It does not go live by itself, because no phone may decide that.
  const versions = await here.db.query("select v.number, v.id = d.live as live from app.design_versions v join app.designs d on d.id = v.design where slug = 'match'");
  assert.deepEqual(versions.sort((a, b) => a.number - b.number), [{ number: 1, live: true }, { number: 2, live: false }]);
});

/* ---------- the evening ---------- */

step("Setup says that nothing waits on any phone", async () => {
  await lookAtServer(laptop);
  await laptop.locator("#phones h3", { hasText: "7 phones and laptops" }).waitFor();
  await laptop.waitForFunction(() => document.querySelectorAll("#phones .device").length === 7);
  assert.equal(await laptop.locator("#phones .waits").count(), 0);
  assert.equal(await laptop.locator(".right-now").getByText(/set aside|still hold/).count(), 0);
});

step("every report and every photo is on the server exactly once", async () => {
  const reports = await here.db.query("select id, form, revision, sent from app.reports"), ids = new Set(reports.map(report => report.id));
  assert.equal(truth.length, MATCHES * 6);
  assert.deepEqual([reports.length, ids.size], [truth.length + 2, truth.length + 2]);
  assert.deepEqual(reports.filter(report => report.revision > 1).map(({ revision, sent }) => [sent.scout, sent.match, revision]), [["Jonah", "qm1", 2]]);
  assert.deepEqual(await here.db.query("select why from app.set_aside"), []);

  const photos = await here.db.query("select p.id, p.sha256, r.team from app.photos p join app.reports r on r.id = p.report");
  const folder = pathOf(here.data, "photos");
  assert.deepEqual(readdirSync(folder).sort(), photos.map(photo => photo.id + ".jpg").sort(), "and nothing else lies there");
  for (const { id, sha256 } of photos) assert.equal(fingerprint(readFileSync(pathOf(folder, id + ".jpg"))), sha256);
  const byTeam = Object.fromEntries(Object.keys(photosTaken).map(team => [team, photos.filter(photo => photo.team === team).length]));
  assert.deepEqual(byTeam, photosTaken);
});

step("the file for a spreadsheet has every number as it was entered", async () => {
  const save = async (name: string) => {
    const [download] = await Promise.all([laptop.waitForEvent("download"), named(laptop, name).click()]);
    return fieldsOf(readFileSync(await download.path(), "utf8"));
  };
  const [head, ...rows] = await save("Match as CSV"), at = head!.indexOf("saved_at");
  assert.deepEqual(head!.slice(-7), ["auto_cycles", "teleop_cycles", "breakdown", "driver_rank", "defense_rank", "comments", "climbs"]);
  assert.ok(rows.every(row => Math.abs(Date.parse(row[at]!) - Date.now()) < 3_600_000));
  assert.deepEqual(rows.map(row => row.toSpliced(at, 1)), truth.toSorted(inOrder).map(told => csvRow(told, key)));

  const [pitHead, ...pits] = await save("Pit as CSV"), field = (row: string[], name: string) => row[pitHead!.indexOf(name)];
  const answers = pits.map(row => [field(row, "team"), field(row, "scout"), field(row, "prog_lang"), field(row, "height"), field(row, "bump")]);
  assert.deepEqual(answers.sort(), [["9981", "Mia", "Python", "27.5", "no answer"], ["9982", "Theo", "Python", "27.5", "no answer"]]);
});

step("so do the tables for outside tools", async () => {
  await updateViews(here.db); // the server does it every minute
  await here.db.tx(async tx => {
    await tx.query("set local role tools");
    const columns = Object.keys(viewRow(truth[0]!)).join(", ");
    const rows = await tx.query("select " + columns + " from match_reports order by length(match), match, seat");
    assert.deepEqual(rows, truth.toSorted(inOrder).map(viewRow));
    assert.deepEqual(await tx.query("select team, height from pit_reports order by team"), [{ team: "9981", height: 27.5 }, { team: "9982", height: 27.5 }]);
  });
});
