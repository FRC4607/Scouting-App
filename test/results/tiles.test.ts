// The tiles of the result screens: every one of them can be read in every look and size, and what those about numbers and words say.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile } from "../../src/server/db/designs.ts";
import type { Answer, Asked, FormDoc, Item, PageDoc, Report } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import type { Widget } from "../../src/widgets/widget.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { change, forgetDrafts, itemsOn, openEditor, turnTo } from "../help/screens/canvas.ts";
import { publishNow, withEvent } from "../help/screens/event.ts";
import { lines, send, until } from "../help/screens/results.ts";
import { AUTO_ID, BROKE_ID, COMMENTS_ID, DEFENSE_ID, DRIVER_ID, join, lookAtServer, open, TELEOP_ID } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

/* ---------- all of them ---------- */

/** One tile for each kind of question it can show, and one with nothing picked when that means something. A new one is here by itself. */
function examplesOf({ type, name, settings }: Widget, asked: Asked[]): Item[] {
  const shows = settings.find(setting => setting.is === "question" || setting.is === "questions");
  const idsOf = (...kinds: string[]) => asked.filter(q => kinds.includes(q.kind)).map(q => q.id);
  const sets: Item["set"][] = !shows || shows.all ? [{}] : [];
  if (shows?.is === "question") for (const kind of shows.kinds) if (idsOf(kind).length) sets.push({ [shows.id]: idsOf(kind)[0] });
  if (shows?.is === "questions") sets.push({ [shows.id]: idsOf(...shows.kinds).slice(0, shows.most) });
  const isNamed = (set: Item["set"]) => shows?.is === "question" && set[shows.id]; // it has the words of its question
  return sets.map((set, n) => ({ id: "t_" + type + "_" + n, type, label: isNamed(set) ? "" : name, width: n % 2 ? "half" : "full", set }));
}

for (const [slug, about, address] of [["team", "team", "/results/team/9974"], ["board", "event", "/results/board"]] as const)
  test("every tile that can stand on a screen about " + about + " is drawn, readable and big enough, in every look and size", async () => {
    const { asked } = (await designFile(here.db, slug))!, all = [...widgets.values()].filter(({ on }) => on.includes(about));
    const items = all.flatMap(widget => examplesOf(widget, asked)), faults: string[] = [], page = await here.admin();
    await publishNow(here, slug, (doc: PageDoc) => ({ ...doc, items }));
    for (const [name, look] of Object.entries(looks)) {
      await publishNow(here, "look", () => look);
      await open(page, here.url + address);
      await page.waitForFunction(count => document.querySelectorAll("[data-question]").length === count, items.length);
      for (const [width, height] of [[320, 568], [390, 844], [1280, 800]] as const) {
        await resize(page, width, height);
        for (const { what, where } of await faultsOn(page)) faults.push([name, width, where, what].join(" "));
      }
    }
    assert.deepEqual(faults, []);
    const silent = await page.locator("[data-question]").evaluateAll(tiles => tiles.filter(tile => {
      const drawn = tile.querySelector(".widget") ?? tile;
      return !drawn.textContent!.trim() && !drawn.querySelector("img");
    }).map(tile => tile.getAttribute("data-question")));
    assert.deepEqual(silent, [], "every one of them says something");
    await page.context().close();
  });

/* ---------- those about numbers and words ---------- */

const RED_ID = "q_614459ed9693", BLUE_ID = "q_bf36d7fd9acc"; // the rankings of both alliances in src/server/start/ranking.json
const TEAMS = ["9971", "9972", "9973", "9974", "9975", "9980B", "10234"].map(number => ({ number, name: "Robot " + number }));
const tile = (type: string, set: Item["set"] = {}, label = "", name = "only"): Item =>
  ({ id: "t_" + type + "_" + name, type, label, width: "full", set });

/** An event of its own without any report, and one screen with these tiles. */
async function onScreen(slug: "team" | "board", items: Item[], work: () => Promise<void>): Promise<void> {
  await withEvent(here, { teams: TEAMS, matches: [] }, async () => {
    await here.db.query("delete from app.reports where event = '2027other'");
    await publishNow(here, slug, (doc: PageDoc) => ({ ...doc, items }));
    await work();
  });
}
const event = "2027other";
const report = (match: string, team: string, columns: Record<string, Answer>, more: Partial<Report> = {}) =>
  send(here, columns, { event, match, team, seat: "red1", ...more });
/** One report for each of these counts, from Q1 on. */
async function cycles(team: string, ...counts: number[]): Promise<void> {
  for (const [n, count] of counts.entries()) await report("qm" + (n + 1), team, { teleop_cycles: count });
}
/** Whoever has ranked the red alliance in this match has given these places. */
const rank = (match: string, places: Record<string, 1 | 2 | 3>) =>
  send(here, { red: Object.fromEntries(Object.entries(places).map(([team, place]) => [team, { place }])) }, { event, match }, "ranking");

async function scout(address: string, name = "Reader"): Promise<Page> {
  const page = await here.phone();
  await join(page, here.url, name + Math.random().toString(36).slice(2, 6));
  await open(page, here.url + address);
  await page.locator("[data-question]").first().waitFor();
  return page;
}

test("a big number says on what it stands, and there is room for words as well", async () => {
  const tiles = [
    tile("stat", { question: TELEOP_ID }), tile("stat", { question: BROKE_ID }, "", "two"),
    tile("stat", { question: DEFENSE_ID, how: "Highest" }, "", "three"), tile("stat", { question: BLUE_ID }, "", "four"),
  ];
  await onScreen("team", tiles, async () => {
    await report("qm1", "9980B", { teleop_cycles: 4, breakdown: true, defense_rank: "na" });
    await report("qm2", "9980B", { teleop_cycles: 7, defense_rank: "na" });
    await report("qm3", "9980B", { teleop_cycles: 6, defense_rank: "na" });
    const page = await scout("/results/team/9980B");
    assert.deepEqual(await lines(page, "[data-question]"), [
      "Teleop cycles 5.7 Average of only 3 matches so far", "Broke down? 1 of 3 matches so far",
      "Defense rank – No defense in 3 of 3 matches",
      "Ranking – No report yet", // red and blue are one question with one name
    ]);
    await page.context().close();
  });
});

test("a big number says which place it is among all teams with enough matches, and equal teams share one", async () => {
  const tiles = [
    tile("stat", { question: TELEOP_ID }), tile("stat", { question: BROKE_ID }, "", "two"), tile("stat", { question: RED_ID }, "", "three"),
  ];
  await onScreen("team", tiles, async () => {
    for (const [team, count] of [["9971", 4], ["9972", 8], ["10234", 4], ["9974", 2]] as const) await cycles(team, count, count, count);
    await cycles("9975", 20);
    for (const match of ["qm1", "qm2", "qm3"]) await rank(match, { 9971: 2, 9972: 1, 9974: 3 });
    const page = await scout("/results/team/9972"), places = async (team: string) => {
      await open(page, here.url + "/results/team/" + team);
      return page.locator("[data-question]").evaluateAll(all => all.map(one => one.querySelector(".place")?.textContent ?? ""));
    };
    assert.deepEqual(await places("9972"), ["the highest of 4", "", "1st of 3"], "a yes or no has no place");
    assert.deepEqual(await places("9971"), ["2nd highest of 4", "", "2nd of 3"]);
    assert.deepEqual(await places("10234"), ["2nd highest of 4", "", ""], "nobody has ranked it");
    assert.deepEqual(await places("9974"), ["4th highest of 4", "", "3rd of 3"]);
    assert.deepEqual(await places("9975"), ["", "", ""], "after one match a place would mean nothing");
    await page.context().close();
  });
});

test("the words below two big numbers side by side stand on one line, however long the numbers are", async () => {
  const half = (question: string, name: string) => ({ ...tile("stat", { question }, "", name), width: "half" as const });
  await onScreen("team", [half(DRIVER_ID, "one"), half(BROKE_ID, "two")], async () => {
    for (const match of ["qm1", "qm2", "qm3"]) await report(match, "9974", { driver_rank: 4 });
    const page = await scout("/results/team/9974");
    for (const width of [360, 390, 1280]) {
      await resize(page, width, 844);
      const [short, long] = await page.locator(".stat").evaluateAll(tiles => tiles.map(tile => {
        const [number, words] = ["b", "small"].map(place => tile.querySelector(place)!.getBoundingClientRect());
        return { height: number!.height, below: words!.top };
      }));
      assert.equal(short!.below, long!.below, width + " px");
      if (width === 360) assert.ok(short!.height > long!.height + 2, "the longer number is smaller");
    }
    await page.context().close();
  });
});

test("match by match has a bar for every match in the order of play, a 0 that can be seen, and a place for one it missed", async () => {
  await onScreen("team", [tile("trend", { question: TELEOP_ID }), tile("trend", { question: RED_ID }, "", "two")], async () => {
    for (const [match, count] of [["sf1m1", 9], ["qm10", 3], ["p1", 6], ["qm9", 0]] as const)
      await report(match, "9974", { teleop_cycles: count });
    await report("qm11", "9974", {}, { outcome: "no_show" });
    await rank("qm9", { 9974: 3, 9971: 2 });
    await rank("qm10", { 9974: 1, 9971: 2 });
    const page = await scout("/results/team/9974");
    assert.deepEqual(await lines(page, "[data-question=t_trend_only] li"), ["6 P1", "0 Q9", "3 Q10", "out Q11", "9 SF1"]);
    const heights = (tile: string) => page.locator(`[data-question=${tile}] li`).evaluateAll(all =>
      all.map(one => Math.round(one.querySelector("i")?.getBoundingClientRect().height ?? -1)));
    assert.deepEqual(await heights("t_trend_only"), [44, 3, 23, -1, 64]);
    assert.deepEqual(await lines(page, "[data-question=t_trend_two] :is(li, .under)"), ["3 Q9", "1 Q10", "out Q11", "1 is best"]);
    const [last, first] = await heights("t_trend_two");
    assert.ok(last! > 10 && first! > last! * 2, "a first place has the longest bar, and the last place has one too");
    const bottoms = await page.locator("[data-question=t_trend_only] i").evaluateAll(all =>
      all.map(one => Math.round(one.getBoundingClientRect().bottom)));
    assert.equal(new Set(bottoms).size, 1, "all of them begin at one line");
    await page.context().close();
  });
});

test("match by match shows the last matches first when there are more than fit, and says why there is nothing", async () => {
  await onScreen("team", [tile("trend", { question: TELEOP_ID })], async () => {
    await cycles("9974", ...Array.from({ length: 18 }, (_, n) => n));
    const page = await scout("/results/team/9974"), last = page.locator("li").last();
    const { right } = await last.evaluate(one => one.getBoundingClientRect());
    assert.ok(right <= 390, "Q18 is in sight");
    assert.deepEqual((await faultsOn(page)), []);
    await report("qm1", "9975", {}, { outcome: "no_show" });
    await open(page, here.url + "/results/team/9975");
    await until(page, "[data-question] :is(li, .under)", ["out Q1"]);
    await send(here, {}, { event: "2027other", team: "9973" }, "pit");
    await send(here, { height: 20 }, { event: "2027other", team: "9973" }, "pit");
    await open(page, here.url + "/results/team/9973");
    await until(page, "[data-question] .widget", ["No report yet"]);
    await page.context().close();
  });
});

test("the last matches stay in sight when the phone is turned and when new ones come in, unless somebody has scrolled away", async () => {
  await onScreen("team", [tile("trend", { question: TELEOP_ID })], async () => {
    await cycles("9974", ...Array.from({ length: 14 }, (_, n) => n));
    const page = await scout("/results/team/9974"), row = page.locator(".trend ol");
    const inSight = () => row.evaluate(row => [...row.children].filter(one => {
      const { left, right } = one.getBoundingClientRect(), edge = row.getBoundingClientRect();
      return left > edge.left - 2 && right < edge.right + 2;
    }).map(one => one.querySelector(".match")!.textContent));
    const [first] = await inSight();
    for (const [width, height] of [[844, 390], [390, 844]] as const) await resize(page, width, height);
    assert.deepEqual([(await inSight())[0], (await inSight()).at(-1)], [first, "Q14"]);
    await report("qm15", "9974", { teleop_cycles: 3 });
    await lookAtServer(page);
    await row.getByText("Q15").waitFor({ state: "attached" });
    assert.equal((await inSight()).at(-1), "Q15");
    await row.evaluate(row => row.scrollTo(0, 0));
    await report("qm16", "9974", { teleop_cycles: 3 });
    await lookAtServer(page);
    await row.getByText("Q16").waitFor({ state: "attached" });
    assert.equal((await inSight())[0], "Q1");
    await page.context().close();
  });
});

test("the bars show the best first, those with few matches below a line, and always the team of the screen with its place", async () => {
  const bars = (more: Item["set"] = {}) => tile("bars", { question: TELEOP_ID, most: 2, ...more });
  await onScreen("team", [bars()], async () => {
    await cycles("9971", 4, 4, 4);
    await cycles("9972", 8, 8, 8);
    await cycles("10234", 4, 4, 4, 4);
    await cycles("9974", 2, 2, 2);
    await cycles("9975", 20);
    const page = await scout("/results/team/9974"), shown = () => lines(page, "[data-question] li");
    assert.deepEqual(await shown(), ["1 9972 3 matches 8.0", "2 10234 4 matches 4.0", "4 9974 3 matches 2.0"], "two teams are second");
    assert.deepEqual(await lines(page, "[data-question] [aria-current]"), ["4 9974 3 matches 2.0"]);
    const widths = await page.locator("[data-question] li i").evaluateAll(all => all.map(one => one.getBoundingClientRect().width));
    assert.deepEqual(widths.map(width => Math.round((width / widths[0]!) * 100)), [100, 50, 25]);

    await open(page, here.url + "/results/team/9975");
    const first = ["1 9972 3 matches 8.0", "2 10234 4 matches 4.0"];
    await until(page, "[data-question] li", [...first, "Fewer than 3 matches with an answer", "9975 1 match 20"]);
    await report("qm1", "9973", { teleop_cycles: null });
    await open(page, here.url + "/results/team/9973");
    await until(page, "[data-question] li", [...first, "9973 1 match No answer –"]); // a team without a number says why
    assert.equal(await page.locator("[data-question] li").last().locator("i").count(), 0, "and nobody may take that for a 0");

    await publishNow(here, "team", (doc: PageDoc) => ({ ...doc, items: [bars({ worst: true })] }));
    await open(page, here.url + "/results/team/9972");
    await until(page, "[data-question] li", ["1 9974 3 matches 2.0", "2 10234 4 matches 4.0", "4 9972 3 matches 8.0"]);
    await page.context().close();
  });
});

/** The first column and one more of every line, also of the line that stands between the teams. */
async function table(page: Page, column: number): Promise<string[]> {
  const rows = await page.locator("tbody tr").evaluateAll(all =>
    all.map(({ children }) => [...children].map(cell => (cell as HTMLElement).innerText)));
  return rows.map(cells => [cells[0], cells[column]].filter(Boolean).join(" | ").replace(/\s+/g, " "));
}
const teamsIn = async (page: Page) => (await table(page, 2)).map(line => line.split(" ")[0]);
const sortBy = (page: Page, title: RegExp) => page.locator("thead").getByRole("button", { name: title }).click();

test("the table begins by number, and a tap on a title sorts it, the best first or turned round, with no numbers always last", async () => {
  await onScreen("board", [tile("table", {}, "All teams")], async () => {
    await cycles("9971", 5, 5, 5);
    await cycles("9972", 8, 8, 8);
    await cycles("10234", 6, 6, 6);
    await cycles("9975", 20);
    await cycles("9980B", 30);
    await report("qm4", "9972", {}, { outcome: "no_show" });
    const page = await scout("/results/board");
    assert.deepEqual(await table(page, 2), [
      "9971 3 matches | 5.0", "9972 3 matches, did not play in 1 | 8.0", "9973 Not watched yet | –", "9974 Not watched yet | –",
      "9975 1 match | 20", "9980B 1 match | 30", "10234 3 matches | 6.0",
    ]);
    assert.deepEqual(await lines(page, "thead th"), [
      "Team", "Auto cycles Per match", "Teleop cycles Per match", "Broke down?", "Driver rank Per match, 5 is Best",
      "Defense rank Per match, 5 is Best",
    ]);
    await sortBy(page, /^Teleop cycles/);
    assert.deepEqual(await teamsIn(page), ["9972", "10234", "9971", "Fewer", "9980B", "9975", "9973", "9974"]);
    await sortBy(page, /^Teleop cycles/);
    assert.deepEqual(await teamsIn(page), ["9971", "10234", "9972", "Fewer", "9975", "9980B", "9973", "9974"]);
    const ways = () => page.locator("thead th").evaluateAll(all => all.map(one => one.getAttribute("aria-sort")));
    assert.deepEqual(await ways(), [null, null, "ascending", null, null, null], "a screen reader hears it too");
    await sortBy(page, /^Auto cycles/);
    assert.deepEqual(await ways(), [null, "descending", null, null, null, null]);
    await sortBy(page, /^Team/);
    assert.deepEqual([await ways(), (await table(page, 2))[0]], [["ascending", null, null, null, null, null], "9971 3 matches | 5.0"]);
    await page.context().close();
  });
});

test("the table shows the columns somebody has picked, says what is special about a number, and a ranking begins with 1", async () => {
  await onScreen("board", [tile("table", {}, "All teams")], async () => {
    await cycles("9971", 4);
    await publishNow(here, "match", without(AUTO_ID));
    const page = await scout("/results/board");
    const titles = await lines(page, "thead th .label");
    assert.deepEqual(titles, ["Teleop cycles", "Broke down?", "Driver rank", "Defense rank"], "nothing that is no longer asked by itself");
    await page.context().close();
  });
  const picked = [DRIVER_ID, AUTO_ID, RED_ID, RED_ID];
  await onScreen("board", [tile("table", { questions: picked, how: "Highest" }, "All teams")], async () => {
    await report("qm1", "9971", { driver_rank: 4 });
    await report("qm2", "9971", { driver_rank: "na" });
    for (const match of ["qm1", "qm2", "qm3"]) await rank(match, { 9971: 2, 9972: 1 });
    const page = await scout("/results/board");
    assert.deepEqual(await lines(page, "thead th"), ["Team", "Driver rank Highest, 5 is Best", "Ranking Best, 1 is best"]);
    assert.equal((await table(page, 1))[0], "9971 2 matches | 4 1 of 2 matches");
    await sortBy(page, /^Ranking/);
    assert.deepEqual((await table(page, 2)).slice(0, 2), ["9972 Not watched yet | 1 3 matches", "9971 2 matches | 2 3 matches"]);
    assert.equal(await page.locator("thead th").last().getAttribute("aria-sort"), "ascending");
    await page.context().close();
  });
  await here.fresh();
});
/** The match form as before, but nobody is asked this any more. */
const without = (question: string) => (doc: FormDoc): FormDoc =>
  ({ ...doc, pages: doc.pages.map(page => ({ ...page, items: page.items.filter(({ id }) => id !== question) })) });

test("below a table that goes on to the right stands how many columns are out of sight, until somebody has swiped to its end", async () => {
  await onScreen("board", [tile("table", {}, "All teams")], async () => {
    const page = await scout("/results/board"), hint = "[data-question] .sideways + small", box = page.locator(".sideways");
    const cut = () => page.locator("thead span").evaluateAll(titles => titles.filter(title => {
      const words = document.createRange();
      words.selectNodeContents(title);
      return words.getBoundingClientRect().right > title.closest(".sideways")!.getBoundingClientRect().right;
    }).length);
    for (const [width, more] of [[320, 3], [360, 2], [390, 2], [430, 1]] as const) {
      await resize(page, width, 844);
      assert.equal(await cut(), more, width + " px");
      await until(page, hint, ["Swipe for " + more + " more column" + (more > 1 ? "s" : "") + ". Tap a title to sort."]);
    }
    await box.evaluate(one => one.scrollTo(9999, 0));
    await until(page, hint, ["Tap a title to sort."]);
    await page.context().close();
    const laptop = await here.admin({ viewport: { width: 430, height: 700 } });
    await open(laptop, here.url + "/results/board");
    await until(laptop, hint, ["Scroll for 1 more column. Tap a title to sort."]);
    await laptop.context().close();
  });
});

test("a number or a word that is longer than its column goes on in the next line and not over the next column", async () => {
  await onScreen("board", [tile("table", { questions: [TELEOP_ID, AUTO_ID] }, "All teams")], async () => {
    await cycles("9971", 1e20, 1e20, 1e20); // typed by mistake
    const page = await scout("/results/board");
    await page.locator("td", { hasText: "100000000000000000000.0" }).waitFor();
    for (const width of [390, 1280]) {
      await resize(page, width, 844);
      assert.deepEqual(await faultsOn(page), [], width + " px");
    }
    await page.context().close();
  });
});

test("whoever leaves a screen while a table or the bars still scroll leaves no fault behind", async () => {
  await onScreen("board", [tile("table", {}, "All teams")], async () => {
    await cycles("9974", ...Array.from({ length: 18 }, (_, n) => n));
    const page = await scout("/results/board");
    const leave = (link: string) => page.evaluate(link => {
      document.querySelector(".sideways")!.scrollBy(-30, 0);
      document.querySelector(".sideways")!.scrollBy(60, 0);
      document.querySelector<HTMLElement>(link)!.click();
    }, link);
    await leave("tbody a[href$='9974']");
    await page.locator(".trend li").first().waitFor();
    await leave("[aria-label=Back]");
    await page.locator("tbody tr").first().waitFor();
    await page.waitForTimeout(100);
    assert.deepEqual(here.problems, []);
    await page.context().close();
  });
});

test("when new reports move the line of a team, the keyboard goes with it", async () => {
  await onScreen("board", [tile("table", {}, "All teams")], async () => {
    await cycles("9971", 5, 5, 5);
    const page = await scout("/results/board");
    await sortBy(page, /^Teleop cycles/);
    await page.locator("tbody a", { hasText: "9974" }).focus();
    await cycles("9974", 9, 9, 9);
    await lookAtServer(page);
    await page.locator("tbody tr:first-child a", { hasText: "9974" }).waitFor();
    assert.match(await page.evaluate(() => document.activeElement!.textContent!), /^9974/);
    await page.context().close();
  });
});

/** Teams with letters behind their number, so that there are enough of them. */
const numberOf = (n: number) => 9971 + (n % 18) + ["", "B", "C", "D"][Math.floor(n / 18)]!;
const MANY = Array.from({ length: 60 }, (_, n) => ({ number: numberOf(n), name: "Robot " + n }));

test("a table that is the only tile takes the height that is there, so that the screen around it does not scroll too", async () => {
  await withEvent(here, { teams: MANY, matches: [] }, async () => {
    await publishNow(here, "board", (doc: PageDoc) => ({ ...doc, items: [tile("table", {}, "All teams")] }));
    await report("qm1", "9971", {}); // before the first one a longer sentence stands above the table
    const page = await here.admin();
    await open(page, here.url + "/results/board");
    for (const [width, height] of [[360, 740], [390, 844], [768, 1024], [1280, 720], [1920, 1080]] as const) {
      await resize(page, width, height);
      const [table, screen, gap] = await page.evaluate(() => {
        const [table, main, card, bar] = [".sideways", "main", "[data-question]", ".bar"].map(place => document.querySelector(place)!);
        const [below, end] = [bar!, card!].map(one => one.getBoundingClientRect());
        return [...[table!, main!].map(one => one.scrollHeight - one.clientHeight), below!.top - end!.bottom];
      });
      assert.ok(table! > 500 && screen === 0 && gap! < 50, [width, table, screen, gap].join(" "));
    }
    await page.context().close();
  });
});

test("with 60 teams and eight columns on a phone the team numbers and the titles stay in sight, and the page does not move", async () => {
  const pits = ["q_a0e9322cdc4f", "q_869d7ef3e18c"], questions = [AUTO_ID, TELEOP_ID, BROKE_ID, DRIVER_ID, DEFENSE_ID, RED_ID, ...pits];
  await withEvent(here, { teams: MANY, matches: [] }, async () => {
    await publishNow(here, "board", (doc: PageDoc) => ({ ...doc, items: [tile("table", { questions }, "All teams")] }));
    for (const [n, { number }] of MANY.entries()) await report("qm" + (n + 1), number, { teleop_cycles: n % 9, driver_rank: "na" });
    const page = await scout("/results/board");
    assert.deepEqual([await page.locator("tbody tr").count(), await page.locator("thead th").count()], [60, 9]);
    assert.deepEqual(await faultsOn(page), []);
    await page.locator(".sideways").evaluate(box => box.scrollTo(400, 1500));
    const seen = await page.evaluate(() => {
      const box = document.querySelector(".sideways")!, { left, top, width, height } = box.getBoundingClientRect();
      const at = (x: number, y: number) => document.elementFromPoint(x, y)!.closest("th, td")!;
      const head = at(left + width / 2, top + 20), first = at(left + 20, top + height / 2);
      const isScrolled = box.scrollLeft > 100 && box.scrollTop > 1000, { scrollWidth } = document.documentElement;
      return { isTitle: head.closest("thead") !== null, isNumber: first.getAttribute("scope") === "row", isScrolled, scrollWidth };
    });
    assert.deepEqual(seen, { isTitle: true, isNumber: true, isScrolled: true, scrollWidth: 390 });
    for (const [place, steps] of [[page.locator("tbody a").nth(20), 15], [page.locator("thead button").last(), 8]] as const) {
      await place.focus();
      for (let n = 1; n <= steps; n++) {
        await page.keyboard.press("Shift+Tab");
        const isClear = await page.evaluate(() => {
          const place = document.activeElement!, { left, right, top, bottom } = place.getBoundingClientRect();
          const x = (left + right) / 2, y = (top + bottom) / 2, frame = 3; // px, and it lies inside
          const edges = [[x, top + 4], [x, bottom - 4], [left + 4, y], [right - 4, y]] as const;
          const isWhole = edges.every(([x, y]) => place.contains(document.elementFromPoint(x, y)));
          return isWhole && place.firstElementChild!.getBoundingClientRect().left >= left + frame;
        });
        assert.ok(isClear, "what the keyboard reaches is never covered, also " + n + " steps back");
      }
    }
    await page.context().close();
  });
});

test("comments stand with their match and team, the newest first, and there are more with a tap", async () => {
  await onScreen("board", [tile("comments", { most: 2 }, "Latest comments")], async () => {
    for (let n = 1; n <= 30; n++) await report("qm" + n, n % 2 ? "9971" : "10234", { comments: "Note " + n }, { scout: "Mia" });
    const page = await scout("/results/board"), shown = () => lines(page, "[data-question] li");
    assert.deepEqual(await shown(), ["10234 Q30 Note 30", "9971 Q29 Note 29"], "a scout does not see who has written it");
    const more = page.getByRole("button", { name: "Show 20 more" });
    await more.click();
    assert.deepEqual([(await shown()).length, (await shown()).at(-1)], [22, "9971 Q9 Note 9"]);
    await page.getByRole("button", { name: "Show 8 more" }).press("Enter");
    assert.equal((await shown()).length, 30);
    assert.deepEqual(await lines(page, "li:focus"), ["10234 Q8 Note 8"], "the button is gone, and the keyboard goes on where it was");
    await page.context().close();

    const admin = await here.admin();
    await open(admin, here.url + "/results/board");
    assert.deepEqual(await shownOn(admin), ["10234 Q30 Note 30 Mia", "9971 Q29 Note 29 Mia"]);
    await admin.context().close();
  });
});
const shownOn = (page: Page) => lines(page, "[data-question] li");

test("a comment keeps its lines, and says which question it answers when a form asks for more than one text", async () => {
  await onScreen("team", [tile("comments", {}, "What scouts wrote"), tile("comments", { question: COMMENTS_ID }, "", "two")], async () => {
    await publishNow(here, "match", (doc: FormDoc) => {
      doc.pages[1]!.items.push({ id: "q_fouls_text", type: "text", label: "Fouls", width: "full", set: {}, column: "fouls" });
      return doc;
    });
    await report("qm1", "9974", { comments: "First line\nSecond line", fouls: "Two" });
    await report("qm2", "9974", { comments: "Never came" }, { outcome: "no_show" });
    const page = await scout("/results/team/9974");
    const [both, one] = [await lines(page, "[data-question=t_comments_only] li"), await lines(page, "[data-question=t_comments_two] li")];
    assert.deepEqual(both, ["Q2 Comments Never came", "Q1 Comments First line Second line", "Q1 Fouls Two"]);
    assert.deepEqual(one, ["Q2 Never came", "Q1 First line Second line"]);
    const height = (words: string) => page.getByText(words, { exact: false }).first().evaluate(one => one.getBoundingClientRect().height);
    assert.ok(await height("First line") > 1.5 * await height("Never came"));
    await page.context().close();
  });
});

test("in the contrast themes of Windows the titles, the bars and the arrow of the sorted column can be seen", async () => {
  await here.fresh();
  for (const colorScheme of ["dark", "light"] as const) {
    const items = [tile("bars", { question: TELEOP_ID }), tile("stat", { question: TELEOP_ID })];
    await publishNow(here, "team", (doc: PageDoc) => ({ ...doc, items }));
    const page = await here.admin({ forcedColors: "active", colorScheme, viewport: { width: 1280, height: 720 } });
    await open(page, here.url + "/results/team/9974");
    await page.locator(".bars li:not(.own) i").first().waitFor();
    const seen = await page.evaluate(() => {
      const style = (place: string) => getComputedStyle(document.querySelector(place)!), { backgroundColor: ground } = style(".question");
      const [bar, own, number] = [style(".bars li:not(.own) i"), style(".own"), style(".stat b")];
      return [
        bar.borderTopStyle === "solid" && bar.borderTopColor !== ground, own.outlineStyle === "solid" && own.outlineColor !== ground,
        number.forcedColorAdjust === "none" && number.color !== ground,
      ];
    });
    assert.deepEqual(seen, [true, true, true], colorScheme + ": bars, the frame of this team, and no ground behind the big number");
    await open(page, here.url + "/results");
    const icon = page.locator("thead .icon"), ground = await icon.evaluate(one => getComputedStyle(one.closest("th")!).backgroundColor);
    assert.notEqual(await icon.evaluate(one => getComputedStyle(one).stroke), ground, colorScheme + ": the arrow");
    await page.context().close();
  }
});

test("a part of a type that this app does not know has a card in its place, and all others are still there", async () => {
  await here.fresh();
  const strange = (id: string, type: string): Item => ({ id, type, label: "Fuel in the tank", width: "full", set: {} });
  const page = await here.admin();
  const [question, gauge] = [strange("q_tank12", "slider"), strange("t_tank12", "gauge")];
  for (const [slug, home, item] of [["match", "p_1132357aff3e", question], ["team", "", gauge]] as const) {
    await change(here, slug, [{ do: "add", home, after: null, value: item }]);
    await openEditor(page, slug);
    if (slug === "match") await turnTo(page, "Finish");
    const card = page.locator("[data-question=" + item.id + "]").getByText("does not know");
    const says = "This app does not know the type " + item.type + ". Update the app, or remove this part.";
    assert.equal(await card.innerText(), "Fuel in the tank\n" + says);
    assert.ok((await itemsOn(page)).length > 3);
  }
  await forgetDrafts(here);
  await page.context().close();
});

test("the editor still shows a tile whose question nobody asks any more, and a screen about all teams is about all there", async () => {
  await here.fresh();
  await publishNow(here, "match", without(TELEOP_ID));
  await here.db.query("delete from app.reports");
  await send(here, { comments: "Fine" }, { match: "qm1", team: "9980", seat: "red1" });
  const page = await here.admin(), [stat] = ((await designFile(here.db, "team"))!.doc as PageDoc).items;
  await page.goto(here.url + "/edit/team");
  await page.locator(`[data-question=${stat!.id}]`, { hasText: /Pick (a|another) question\./ }).waitFor();
  await page.goto(here.url + "/edit/board");
  await page.locator("[data-question] .comments a", { hasText: "9980" }).waitFor(); // whichever team the editor has at hand
  await page.context().close();
});
