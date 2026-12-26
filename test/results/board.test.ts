// The event board: where every report is, how the lead scout gets the missing ones, and which phones have to go to a signal.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { BrowserContextOptions, Locator, Page } from "playwright-core";
import { SEATS, teamIn } from "../../src/shared/schedule.ts";
import type { EventInfo, Match, Seat } from "../../src/shared/types.ts";
import { breathe } from "../help/hands.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { phone, play, report } from "../help/screens/board.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { lines, send, until } from "../help/screens/results.ts";
import { bumper, countAndSave, join, lookAtServer, open, press, title } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const ADDRESS = "/results/board";
/* The tiles of src/server/start/board.json. */
const BOARD = "[data-question=t_923a21b9fcd5]", MISSING = "[data-question=t_c0c6982b7b46]", PHONES = "[data-question=t_4f62402b0279]";
const COUNTS = BOARD + " .counts li";
async function openBoard(options?: BrowserContextOptions): Promise<Page> {
  const page = await here.admin(options);
  await open(page, here.url + ADDRESS);
  await page.locator(BOARD).waitFor();
  return page;
}
const grid = (page: Page): Locator => page.getByRole("grid");
/** The square of one report, such as "Q9 Blue 3". */
const square = (page: Page, place: string): Locator => page.getByRole("button", { name: new RegExp("^" + place + ", ") });
const SAID = BOARD + " div[role=status]"; // what stands below the board about the square that was tapped
const said = async (page: Page): Promise<string> => (await lines(page, SAID))[0]!;
/** The time of the day depends on when this runs, and just after midnight there is a day in its place. */
const withoutTime = (line: string): string => line.replace(/since (\d+:\d+ [AP]M|\w+ \d+)/, "since then");
/** The robot of a report, such as "qm9 blue3". */
const teamAt = ({ matches }: EventInfo, place: string): string => {
  const [key, seat] = place.split(" ");
  return teamIn(matches.find(match => match.key === key)!, seat as Seat)!;
};
/** "9974 Prairie Bots" */
const nameAt = (event: EventInfo, place: string): string => {
  const team = teamAt(event, place);
  return team + " " + event.teams.find(({ number }) => number === team)!.name;
};

/** Fourteen matches are over, and something is wrong in every way there is. */
async function afternoon(): Promise<EventInfo> {
  const late = ["qm3 blue3", "qm9 blue3", "qm12 blue2", "qm13 blue2", "qm14 blue2", "qm13 blue1", "qm14 blue1", "qm14 red3", "qm6 red1"];
  const event = await play(here, { over: 14, of: 20, without: late });
  await report(here, { match: "qm6", seat: "red1", team: "9917", scout: "Jonah" }, 70);
  await report(here, { match: "qm7", seat: "red2", team: teamAt(event, "qm7 red2"), scout: "Mia" }, 60);
  await phone(here, "Mia", { ago: 6, holds: ["qm13 blue1", "qm14 blue1"], photos: 1 });
  await phone(here, "Theo", { ago: 40 });
  await phone(here, "Priya", { ago: 2, begun: ["qm14 red3", "qm15 red3"] });
  return event;
}

/* ---------- 80 matches ---------- */

/** The matches one can see as a whole, right of the names of the robots. */
const matchesInSight = (page: Page): Promise<string[]> => grid(page).evaluate(table => {
  const { right: edge } = table.parentElement!.getBoundingClientRect();
  const { right: names } = table.querySelector("tbody th")!.getBoundingClientRect();
  return [...table.querySelectorAll("thead th")].slice(1).filter(title => {
    const { left, right } = title.getBoundingClientRect();
    return left > names - 1 && right < edge + 1;
  }).map(title => title.textContent!);
});
const scrollTo = (page: Page, left: number) => grid(page).evaluate((table, left) => { table.parentElement!.scrollLeft = left; }, left);

test("with 80 matches on a phone the board opens at the last one that is over, and the robots stay in sight while the matches go by", async () => {
  await play(here, { over: 43 });
  const page = await openBoard(), robot = page.getByRole("rowheader", { name: "Blue 3 Sam" }), place = await robot.boundingBox();
  await page.waitForFunction(() => document.querySelector("[role=grid]")!.parentElement!.scrollLeft > 0);
  assert.ok((await matchesInSight(page)).length >= 5);
  for (const width of [390, 320, 360, 375, 412]) {
    await resize(page, width, 844);
    assert.equal((await matchesInSight(page)).at(-1), "Q43", width + " px");
  }
  await scrollTo(page, 0);
  assert.equal((await matchesInSight(page))[0], "Q1");
  assert.equal((await robot.boundingBox())!.x, place!.x);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "only the board scrolls");
  await page.context().close();
});

test("a square that was tapped does not shine through where it lies below the names", async () => {
  await play(here, { over: 3, of: 20 });
  const page = await openBoard({ viewport: { width: 390, height: 1400 } }), rows = (await grid(page).locator("tbody").boundingBox())!;
  const names = () => page.screenshot({ clip: { ...rows, width: 60 } });
  await scrollTo(page, 46);
  const before = await names();
  await scrollTo(page, 0);
  await square(page, "Q1 Blue 2").click();
  await scrollTo(page, 46);
  assert.ok(before.equals(await names()));
  await page.context().close();
});

test("a board that stays open goes on with the matches, unless somebody has scrolled away", async () => {
  const { matches } = await play(here, { over: 30, of: 60 }), page = await openBoard();
  const end = async (n: number) => {
    for (const seat of SEATS) await report(here, { match: "qm" + n, seat, team: teamIn(matches[n - 1]!, seat) }, 6);
    const isIn = square(page, "Q" + n + " Blue 3").and(page.locator("[aria-label$=', in']"));
    // A look at the server that was under way already can have missed them.
    for (let looks = 0; looks < 20 && !(await isIn.count()); looks++) await lookAtServer(page).then(() => breathe(page));
  };
  await end(31);
  assert.equal((await matchesInSight(page)).at(-1), "Q31");
  await square(page, "Q31 Red 1").click();
  await page.locator(SAID).getByRole("link").first().click();
  await page.goBack();
  await end(32);
  assert.equal((await matchesInSight(page)).at(-1), "Q32", "also after a look at a team");
  await scrollTo(page, 100);
  const seen = await matchesInSight(page);
  await end(33);
  assert.deepEqual(await matchesInSight(page), seen);
  await page.context().close();
});

test("when the phone is turned, the last match that is over stays in sight, unless somebody has scrolled away", async () => {
  await play(here, { over: 40, of: 40 });
  const page = await openBoard({ viewport: { width: 844, height: 390 } });
  const turn = async (width: number, height: number): Promise<string[]> => {
    await resize(page, width, height);
    return matchesInSight(page);
  };
  for (const [width, height] of [[390, 844], [844, 390], [390, 844]] as const) assert.equal((await turn(width, height)).at(-1), "Q40");
  await scrollTo(page, 0);
  assert.equal((await turn(844, 390))[0], "Q1");
  await page.context().close();
});

/* ---------- states ---------- */

test("the numbers above the board say how many reports are in each state, and what its mark means", async () => {
  await afternoon();
  const page = await openBoard();
  await until(page, COUNTS, [
    "2 missing", "1 begun, not saved", "3 on a silent phone", "2 on a phone", "1 with another number", "1 reported twice", "74 in",
  ]);
  const markOf = (place: Locator) => place.evaluate(mark => mark.className + (mark.querySelector("path")?.getAttribute("d") ?? ""));
  assert.equal(await markOf(page.locator(".counts .mark").first()), await markOf(square(page, "Q9 Blue 3")));
  await page.context().close();
});

/* ---------- the six robots of a match ---------- */

/** The name of a match above the squares, such as "Q17". */
const nameOf = (page: Page, match: string): Locator => grid(page).getByRole("button", { name: match, exact: true });

test("a tap on a match shows its six robots with the first two numbers of the team page, also before it is played and without signal", async () => {
  const { matches } = await play(here, { over: 14, of: 20 }), { red, blue } = matches[16]!, page = await here.phone();
  await send(here, { teleop_cycles: 12, auto_cycles: 4 }, { match: "qm14", seat: "red1", team: red[0]! });
  await join(page, here.url, "Kim");
  await open(page, here.url + ADDRESS);
  await until(page, COUNTS, ["1 with another number", "83 in"]); // the report above is about a robot that does not play in Q14
  await page.context().setOffline(true);
  await nameOf(page, "Q17").click();
  const titles = await lines(page, SAID + " thead th");
  assert.deepEqual(titles.map(line => /^Q\d+|^\w+ cycles/.exec(line)![0]), ["Q17", "Teleop cycles", "Auto cycles"]);
  const robots = await lines(page, SAID + " tbody tr");
  assert.deepEqual(robots.map(line => /^\w+ \d \w+/.exec(line)![0]), [
    ...red.map((team, n) => `Red ${n + 1} ${team}`), ...blue.map((team, n) => `Blue ${n + 1} ${team}`),
  ]);
  await page.locator(SAID).getByRole("link", { name: red[0]! }).click();
  await page.locator(".stat b").first().waitFor();
  const [teleop, auto] = await lines(page, ".stat b");
  assert.ok(robots[0]!.endsWith([" matches", teleop, auto].join(" ")) && Number(teleop) > Number(auto), robots[0]);
  await page.goBack();
  assert.deepEqual(await lines(page, SAID + " tbody tr"), robots, "whoever comes back from a robot goes on with the next one");
  await nameOf(page, "Q17").click();
  assert.equal(await said(page), "Tap a match for its six robots, or a square for one report. Swipe for other matches.");
  await page.context().close();
});

test("the six robots stand right beside their seats, and with very large letters their table scrolls by itself", async () => {
  await play(here, { over: 3, of: 6 });
  const page = await openBoard();
  await nameOf(page, "Q2").click();
  const gaps = await page.locator(SAID + " tbody tr").evaluateAll(rows => rows.map(row =>
    row.querySelector(".team")!.getBoundingClientRect().left - row.querySelector(".pill")!.getBoundingClientRect().right));
  assert.ok(gaps.length === 6 && Math.max(...gaps) < 16, gaps.join());
  for (const width of [320, 390]) {
    await resize(page, width, 844, "200%");
    assert.deepEqual((await faultsOn(page)).filter(({ what }) => /cut|sticks out|sideways/.test(what)), [], width + " px");
  }
  await page.context().close();
});

/* ---------- colors ---------- */

/** The share of points in which these two pictures differ clearly, when nobody can see a color. */
const difference = (page: Page, pictures: [string, string]): Promise<number> => page.evaluate(async pictures => {
  const [one, other] = await Promise.all(pictures.map(async picture => {
    const image = new Image(), canvas = document.createElement("canvas"), pen = canvas.getContext("2d")!;
    image.src = "data:image/png;base64," + picture;
    await image.decode();
    [canvas.width, canvas.height] = [image.width, image.height];
    pen.drawImage(image, 0, 0);
    const { data } = pen.getImageData(0, 0, image.width, image.height);
    return Array.from({ length: data.length / 4 }, (_, n) => 0.21 * data[n * 4]! + 0.72 * data[n * 4 + 1]! + 0.07 * data[n * 4 + 2]!);
  }));
  return one!.filter((grey, n) => Math.abs(grey - other![n]!) > 50).length / one!.length;
}, pictures);

test("without any colors no two states look alike, and what somebody has to look for is as light as the rest is dark, in every look", async () => {
  for (const [name, look] of Object.entries({ ...looks, "black buttons": { ...looks.dunes, accent: looks.dunes.ink } })) {
    await here.fresh(); // a report counts as being written for minutes only, and a busy computer needs them for each look
    const { matches } = await afternoon();
    for (const seat of ["red1", "red2"] as const) await report(here, { match: "qm15", seat, team: teamIn(matches[14]!, seat) }, 1);
    await publishNow(here, "look", () => look);
    const page = await openBoard(), marks = new Map<string, string>();
    const places = ["Q8 Red 1", "Q9 Blue 3", "Q14 Red 3", "Q14 Blue 1", "Q12 Blue 2", "Q7 Red 2", "Q6 Red 1", "Q15 Blue 1", "Q16 Blue 1"];
    for (const one of places.map(place => square(page, place))) {
      const [, state] = /, (.+)$/.exec((await one.getAttribute("aria-label"))!)!;
      marks.set(state!, (await one.screenshot()).toString("base64"));
    }
    assert.equal(marks.size, 9);
    for (const [state, picture] of marks) for (const [other, another] of marks) if (state < other)
      assert.ok(await difference(page, [picture, another]) > 0.04, [name, state, other].join(": "));
    for (const state of ["missing", "begun, not saved"])
      assert.ok(await difference(page, [marks.get(state)!, marks.get("in")!]) > 0.4, name + ": " + state);
    const one = square(page, "Q8 Red 1");
    await one.click();
    const picked = (await one.screenshot()).toString("base64");
    assert.ok(await difference(page, [picked, marks.get("in")!]) > 0.04, name + ": the one that was tapped");
    await page.context().close();
  }
});

test("a tap on a square says where the report is and what to do, and a second tap closes it", async () => {
  const event = await afternoon(), page = await openBoard({ viewport: { width: 390, height: 640 } });
  const cases: [title: string, place: string, known: RegExp, todo: RegExp][] = [
    ["Q9 Blue 3", "qm9 blue3", /Missing\. Ask Sam/, /If nobody has it, watch the video of the match and fill it in\. Fill it in/],
    ["Q14 Red 3", "qm14 red3", /Priya has begun it and not saved it/, /Ask Priya to finish it under My reports\./],
    ["Q14 Blue 1", "qm14 blue1", /On Mia’s phone, not sent/, /Take it to a signal and open the app there\. It sends by itself\./],
    ["Q12 Blue 2", "qm12 blue2", /Theo’s phone has been silent since .+/, /Take it to a signal and open the app there\. .+/],
    ["Q7 Red 2", "qm7 red2", /2 reports, Avery and Mia/, /They count as one match\. .+ Open Avery’s report Open Mia’s report/],
    ["Q6 Red 1", "qm6 red1", /The report says 9917, the schedule \d{4}/, /If the report is wrong, Jonah can correct it under My reports\. Open Jonah’s report/],
    ["Q8 Blue 1", "qm8 blue1", /The report is in/, /By Mia, saved .+\. Open Mia’s report/],
    ["Q15 Blue 1", "qm15 blue1", /Not played yet/, /Mia watches it\./],
  ];
  for (const [title, place, known, todo] of cases) {
    await square(page, title).click();
    const [match, side, n] = title.split(" "), robot = [side, n, match, nameAt(event, place)].join(" ");
    assert.match(await said(page), new RegExp("^" + [known.source, robot, todo.source].join(" ") + "$"));
  }
  assert.equal(await grid(page).getByRole("button", { pressed: true }).count(), 1);
  await breathe(page);
  await page.locator(".screen-body").evaluate(body => body.scrollTo(0, 0));
  await square(page, "Q14 Red 1").click();
  const below = await page.locator(SAID).evaluate(place =>
    place.getBoundingClientRect().bottom - place.closest(".screen-body")!.getBoundingClientRect().bottom);
  assert.ok(below < 1, "on a low phone the words come into sight");
  await square(page, "Q15 Blue 1").click();
  await breathe(page);
  await square(page, "Q15 Blue 1").click();
  assert.equal(await said(page), "Tap a match for its six robots, or a square for one report. Scroll for other matches.");
  await square(page, "Q9 Blue 3").click();
  await page.locator(SAID).getByRole("link").click();
  assert.equal(new URL(page.url()).pathname, "/results/team/" + teamAt(event, "qm9 blue3"));
  await page.context().close();
});

test("an admin fills in what nobody has right from the board, and opens the reports that are here", async () => {
  const event = await afternoon(), page = await openBoard();
  await square(page, "Q9 Blue 3").click();
  await page.locator(SAID).getByRole("button", { name: "Fill it in" }).click();
  await bumper(page, new RegExp("^Team " + nameAt(event, "qm9 blue3") + " Q9 Blue 3$"));
  assert.match(new URL(page.url()).pathname, /^\/fill\//);
  await page.goBack();
  await square(page, "Q7 Red 2").click();
  await page.locator(SAID).getByRole("link", { name: "Open Mia’s report" }).click();
  await page.getByText(/^Mia saved this Match report /).waitFor();
  await bumper(page, new RegExp("^Back|^Team " + nameAt(event, "qm7 red2") + " Q7 Red 2$"));
  await page.context().close();
});

test("a button has room above it, and what only says something does not look like the chip at the top", async () => {
  await afternoon();
  const page = await openBoard(), key = page.getByRole("button", { name: "Fill it in" });
  await square(page, "Q9 Blue 3").click();
  const room = await key.first().evaluate(key => {
    const words = key.closest(".words")!.querySelector(":scope > small")!;
    return key.getBoundingClientRect().top - words.getBoundingClientRect().bottom;
  });
  assert.ok(room >= 7, room + " px");
  const looks = (place: string) => page.locator(place).first().evaluate(one => {
    const { backgroundColor, borderTopStyle } = getComputedStyle(one);
    return [backgroundColor, borderTopStyle];
  });
  assert.deepEqual(await looks(PHONES + " .silent"), ["rgba(0, 0, 0, 0)", "none"]);
  assert.notDeepEqual(await looks(".chip"), await looks(PHONES + " .silent"));
  await page.context().close();
});

test("while the match form is off the phones the board offers nobody to fill it in, and says what helps", async () => {
  await play(here, { over: 6, of: 12, without: ["qm5 blue2"] });
  await putAway(here, "match");
  const page = await openBoard();
  await square(page, "Q5 Blue 2").click();
  assert.match(await said(page), /and fill it in\. For that, put the match form back on the phones in Setup\.$/);
  assert.equal(await page.getByRole("button", { name: "Fill it in" }).count(), 0);
  await page.context().close();
});

test("a report that was filled in or opened on the board leads back to the same place there, and one from the list to the list", async () => {
  await afternoon();
  const page = await openBoard({ viewport: { width: 390, height: 640 } });
  const place = () => page.locator(".screen-body").evaluate(body => body.scrollTop);
  await square(page, "Q9 Blue 3").click();
  await press(page, "Fill it in");
  await countAndSave(page, 3);
  await title(page, "Event board");
  await square(page, "Q9 Blue 3").and(page.locator("[aria-label$=', in']")).waitFor();
  assert.match(await said(page), /^The report is in Blue 3 Q9 /, "the square is still the one that was tapped");

  await square(page, "Q7 Red 2").click();
  await page.locator(SAID).getByRole("link", { name: "Open Mia’s report" }).scrollIntoViewIfNeeded();
  const before = await place();
  await press(page, "Open Mia’s report");
  await page.getByText(/^Mia saved this Match report /).waitFor();
  await press(page, "Back");
  await title(page, "Event board");
  assert.ok(before > 0 && await place() === before, before + " px");
  await press(page, "Open Mia’s report");
  await page.reload();
  await press(page, "Back");
  await title(page, "Event board");

  await page.goto(here.url + "/reports");
  await page.locator(".rows a").first().click();
  await press(page, /^Back/);
  assert.equal(new URL(page.url()).pathname, "/reports");
  await page.context().close();
});

test("right after a match nobody is looked for", async () => {
  await play(here, { over: 6, of: 12, ago: 1, without: ["qm6 blue1", "qm6 blue2", "qm2 red1"] });
  await phone(here, "Mia", { ago: 3 });
  const page = await openBoard();
  await until(page, COUNTS, ["1 missing", "2 being written", "33 in"]);
  assert.match((await lines(page, MISSING))[0]!, /Q6 has just ended\. 2 reports are still being written\.$/);
  await page.context().close();
});

/* ---------- the list ---------- */

test("the list says where every missing report is, those of one phone or one scout stand together, and the last match comes first", async () => {
  const event = await afternoon(), page = await openBoard(), team = (place: string) => teamAt(event, place);
  const signal = "Take it to a signal and open the app there. It sends by itself.";
  assert.deepEqual((await lines(page, MISSING + " li")).map(withoutTime), [
    [
      "Priya has begun it and not saved it", "Red 3 Q14", nameAt(event, "qm14 red3"), "Ask Priya to finish it under My reports.",
    ],
    ["On Mia’s phone, not sent", "Blue 1 Q14", team("qm14 blue1"), "Q13", team("qm13 blue1"), signal],
    [
      "Theo’s phone has been silent since then", "Blue 2 Q14", team("qm14 blue2"), "Q13", team("qm13 blue2"), "Q12", team("qm12 blue2"), signal,
    ],
    ["Missing. Ask Sam", "Blue 3 Q9", team("qm9 blue3"), "Q3", team("qm3 blue3"), "If nobody has it, watch the video of the match and fill it in."],
    [
      "2 reports, Avery and Mia", "Red 2 Q7", nameAt(event, "qm7 red2"),
      "They count as one match. If one is about another robot, its scout can correct it under My reports. Open Avery’s report Open Mia’s report",
    ],
    [
      "The report says 9917, the schedule " + team("qm6 red1"), "Red 1 Q6", nameAt(event, "qm6 red1"),
      "If the report is wrong, Jonah can correct it under My reports. Open Jonah’s report",
    ],
  ].map(line => line.join(" ")));
  await page.context().close();
});

test("a phone that was silent for a whole morning takes little room, and the older matches can be opened", async () => {
  await play(here, { over: 24, of: 30, without: Array.from({ length: 15 }, (_, n) => "qm" + (n + 10) + " blue2") });
  await phone(here, "Theo", { ago: 140 });
  const page = await openBoard(), list = page.locator(MISSING), old = list.getByText("Q10");
  assert.equal(await list.getByRole("listitem").count(), 1);
  assert.equal(await old.isVisible(), false);
  await list.getByText("9 more").click();
  assert.equal(await old.isVisible(), true);
  await page.context().close();
});

/* ---------- somebody who is not an admin ---------- */

test("scouts see what is missing without any names, and what to do when it is their own", async () => {
  await afternoon();
  const page = await here.phone();
  await join(page, here.url, "Kim");
  await open(page, here.url + ADDRESS);
  await until(page, COUNTS, ["5 missing", "1 begun, not saved", "2 on a phone", "1 with another number", "1 reported twice", "74 in"]);
  await page.locator(MISSING).getByText("Is one of them yours? Look under My reports on your phone.").waitFor();
  assert.equal(await page.locator(PHONES).count(), 0);
  for (const place of ["Q9 Blue 3", "Q14 Red 3", "Q15 Blue 1", "Q7 Red 2"]) {
    await square(page, place).click();
    const [words] = await lines(page, "main");
    for (const name of ["Jonah", "Avery", "Priya", "Mia", "Theo", "Sam"]) assert.ok(!words!.includes(name), place + ": " + name);
    const ways = page.getByRole("button", { name: "Fill it in" }).or(page.locator("main a[href^='/reports']"));
    assert.equal(await ways.count(), 0, "the way into the reports is for admins");
  }
  await page.context().close();
});

/* ---------- phones ---------- */

test("phones that hold something stand there with what it is, the longest silent first, and those that are only switched off are counted", async () => {
  const DAY = 24 * 60, starts = new Date(Date.now() - 3 * DAY * 60_000).toISOString().slice(0, 10);
  await play(here, { over: 6, of: 12, without: ["qm5 blue2", "qm6 blue2"], change: () => ({ starts }) });
  await phone(here, "Theo", { ago: 30 });
  await phone(here, "Mia", { ago: 6, holds: ["qm6 blue1"], photos: 1 });
  await phone(here, "Lena", { ago: 2 * DAY, photos: 4 });
  await phone(here, "Zoe", { ago: 26 * 60 });
  await phone(here, "Old tablet", { ago: 9 * DAY, photos: 9 }); // from the event before
  const page = await openBoard(), phones = page.locator(PHONES);
  assert.deepEqual((await lines(page, PHONES + " li")).map(withoutTime), [
    "Old tablet Silent since then 9 reports and photos not sent yet", "Lena Silent since then 4 reports and photos not sent yet",
    "Theo Silent since then 2 reports most likely on it", "Mia Seen 6 minutes ago 2 reports and photos not sent yet",
  ]);
  await phones.getByText("1 phone was last heard of yesterday or before. What it has saved since then is not known.").waitFor();
  await page.context().close();
});

test("when every report is in and no phone holds anything, the board says what it knows", async () => {
  await play(here, { over: 6, of: 12 });
  const page = await openBoard();
  await page.locator(MISSING).getByText("Nothing is missing. Every report up to Q6 is in.").waitFor();
  await page.locator(PHONES).getByText("Every phone had sent what it had when it was last heard of.").waitFor();
  await page.context().close();
});

/* ---------- when there is little to go by ---------- */

test("before the first match, without a schedule and without anything the board says what is so", async () => {
  await play(here, { over: 0, of: 12 });
  const early = await openBoard();
  await early.locator(MISSING).getByText("No match is over yet.").waitFor();
  assert.equal(await grid(early).getByRole("button", { name: /not played yet$/ }).count(), 72);
  await early.context().close();

  await play(here, { over: 3, of: 3, without: ["qm2 blue2"], change: () => ({ matches: [] }) });
  const typed = await openBoard();
  await typed.locator(BOARD).getByText("There is no schedule yet. Setup says when it comes, and there it can be typed too.").waitFor();
  await until(typed, COUNTS, ["1 missing", "17 in"]); // the matches that somebody has reported are there
  await typed.context().close();

  await here.db.query("delete from app.reports", []);
  const empty = await openBoard();
  await empty.locator(MISSING).getByText("Without a schedule nobody can say what is missing.").waitFor();
  assert.equal(await grid(empty).count(), 0);
  await empty.context().close();
});

test("in the playoffs a report counts although the schedule has no teams and no times yet", async () => {
  const playoffs = ["sf1m1", "sf2m1"].map((key): Match => ({ key, time: null, red: [], blue: [] }));
  const untimed = ({ matches }: EventInfo) => ({ matches: [...matches.map(match => ({ ...match, time: null })), ...playoffs] });
  await play(here, { over: 6, of: 6, change: untimed });
  const page = await openBoard();
  assert.equal(await page.getByRole("columnheader", { name: "SF1" }).count(), 0, "nobody has to watch the playoffs");
  for (const seat of ["red1", "red2", "blue1"] as const) await report(here, { match: "sf1m1", seat, team: "998" + SEATS.indexOf(seat) }, 6);
  await lookAtServer(page);
  await page.getByRole("columnheader", { name: "SF1" }).waitFor();
  await until(page, COUNTS, ["3 missing", "39 in"]);
  await square(page, "SF2 Red 1").click();
  assert.equal(await said(page), "The schedule has no robot here yet Red 1 SF2 Jonah watches it.");
  await nameOf(page, "SF2").click();
  assert.equal(await said(page), "The schedule has no robots for Semifinal 2 yet.");
  await nameOf(page, "SF1").click();
  assert.deepEqual((await lines(page, SAID + " tbody tr")).map(line => /^\w+ \d( \d+)?/.exec(line)![0]), [
    "Red 1 9980", "Red 2 9981", "Red 3", "Blue 1 9983", "Blue 2", "Blue 3",
  ], "scouts have typed three of them");
  await page.context().close();
});

/* ---------- keyboard and screen reader ---------- */

test("the Tab key stops once at the board, the arrow keys go through it, and what has the focus never lies below the names", async () => {
  await play(here, { over: 30, of: 60 });
  const page = await openBoard();
  const focused = () => page.locator(":focus").evaluate(one => one.getAttribute("aria-label") ?? one.textContent!.trim());
  assert.equal(await grid(page).locator("[tabindex='0']").count(), 1);
  await page.locator("h1").focus();
  for (let n = 0; n < 20 && !/^Q/.test(await focused()); n++) await page.keyboard.press("Tab");
  assert.equal(await focused(), "Q30 Red 1, in", "the last match that is over");
  for (const key of ["ArrowDown", "ArrowDown", "ArrowRight"]) await page.keyboard.press(key);
  assert.equal(await focused(), "Q31 Red 3, not played yet");
  await page.keyboard.press("ArrowUp");
  for (let n = 0; n < 12; n++) await page.keyboard.press("ArrowLeft");
  assert.equal(await focused(), "Q19 Red 2, in");
  assert.ok((await matchesInSight(page)).includes("Q19"));
  await page.keyboard.press("Enter");
  assert.match(await said(page), /^The report is in Red 2 Q19/);
  await page.keyboard.press("Tab");
  const isAtLink = await page.locator(SAID).getByRole("link").first().evaluate(link => link === document.activeElement);
  assert.ok(isAtLink, "the way on leads out of the board");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(), "Q19 Red 2, in", "and the way back to where it was");
  for (const key of ["ArrowUp", "ArrowUp", "Enter"]) await page.keyboard.press(key);
  assert.equal(await focused(), "Q19", "above the first robot stands the match itself");
  assert.equal((await lines(page, SAID + " thead th"))[0], "Q19");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await focused(), "Q19");
  await page.context().close();
});

test("a screen reader gets a table with a title for every match and every robot, and the state of every report in words", async () => {
  await play(here, { over: 3, of: 4, without: ["qm2 blue3"] });
  const page = await openBoard(), spoken = await spokenOn(page);
  const names = (role: string) => spoken.filter(part => part.role === role).map(part => part.name);
  assert.match(names("grid").join(), /^Reports by match\./);
  assert.deepEqual(names("columnheader"), ["Robot", "Q1", "Q2", "Q3", "Q4"]);
  assert.deepEqual(names("rowheader"), ["Red 1 Jonah", "Red 2 Avery", "Red 3 Priya", "Blue 1 Mia", "Blue 2 Theo", "Blue 3 Sam"]);
  assert.deepEqual(names("button").filter(name => /Blue 3/.test(name)), [
    "Q1 Blue 3, in", "Q2 Blue 3, missing", "Q3 Blue 3, in", "Q4 Blue 3, not played yet",
  ]);
  await page.context().close();
});

/* ---------- sizes and colors ---------- */

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " the board is big enough, readable and inside the screen, from 320 to 1280 px and with large text", async () => {
    await publishNow(here, "look", () => look);
    await afternoon();
    const page = await openBoard();
    for (const [what, picked] of [["a report", square(page, "Q14 Red 3")], ["the six robots", nameOf(page, "Q14")]] as const) {
      await resize(page, 390, 844);
      await picked.click();
      for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800]] as const) for (const text of ["100%", "150%", "200%"]) {
        await resize(page, width, height, text);
        assert.deepEqual(await faultsOn(page), [], [name, what, width, text].join(" "));
      }
    }
    await page.context().close();
  });
