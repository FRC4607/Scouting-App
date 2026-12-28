// The result screens around their tiles: which one opens, what stands above it, what it says when there is nothing to see, the way back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { eventInfo } from "../../src/server/db/events.ts";
import { SEATS } from "../../src/shared/schedule.ts";
import type { FormDoc, Item, PageDoc } from "../../src/shared/types.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow, putAway, withEvent } from "../help/screens/event.ts";
import { lines, send, until } from "../help/screens/results.ts";
import { begin, lookAtServer, open, press, settled, TELEOP_ID, title } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const AGE = ".state > span", CARD = ".nothing";
/** The tab of this screen, and which item of the bar is the one somebody is on. */
const isAt = (page: Page) => lines(page, ".tabs [aria-current], .bar [aria-current]");

test("Results opens the first screen about all teams, the others are tabs with an address of their own, and Back works", async () => {
  const { page, end } = await begin(here);
  await press(page, "Results");
  await title(page, "Teams");
  assert.deepEqual([await isAt(page), await lines(page, ".tabs button")], [["Teams", "Results"], ["Teams", "Event board", "Picklist", "Match planner"]]);
  await press(page, "Event board");
  await title(page, "Event board");
  assert.deepEqual(await isAt(page), ["Event board", "Results"]);
  assert.deepEqual([new URL(page.url()).pathname, await page.title()], ["/results/board", "Event board, CIS Scouting"]);
  await page.goBack();
  await title(page, "Teams");
  for (const [slug, wanted] of [["teams", "Teams"], ["board", "Event board"], ["picklist", "Picklist"], ["planner", "Match planner"], ["nothing", "Teams"], ["team", "Teams"]] as const) {
    await open(page, here.url + "/results/" + slug);
    await title(page, wanted);
  }
  await end();
});

test("on a wide screen the tiles stand on the lines of the header, as on the other screens", async () => {
  const admin = await here.admin({ viewport: { width: 1280, height: 720 } });
  for (const address of ["/results", "/results/board"]) {
    await open(admin, here.url + address);
    await admin.locator("[data-question]").first().waitFor();
    const [mark, first, chip] = await admin.evaluate(() => ["header :is(img, svg)", "[data-question]", ".chip"].map(place => {
      const { left, right } = document.querySelector(place)!.getBoundingClientRect();
      return { left, right };
    }));
    const [left, right] = [mark!.left - first!.left, chip!.right - first!.right];
    assert.ok(Math.abs(left) < 3 && Math.abs(right) < 3, address + ": " + left + " and " + right);
  }
  await admin.context().close();
});

test("only an admin finds the way to the editor of the screen, and which phones hold something, and every screen leads to its own", async () => {
  const { page, end } = await begin(here), admin = await here.admin();
  for (const [slug, editor] of [["", "/edit/teams"], ["board", "/edit/board"], ["team/9974", "/edit/team"]] as const) {
    await open(page, here.url + "/results/" + slug);
    await open(admin, here.url + "/results/" + slug);
    assert.equal(await page.getByText("Edit this screen").count(), 0);
    assert.equal(await admin.getByRole("link", { name: "Edit this screen" }).getAttribute("href"), editor);
    const phones = (one: Page) => one.getByRole("group", { name: "Take these to a signal" }).count();
    assert.deepEqual([await phones(page), await phones(admin)], [0, slug === "board" ? 1 : 0]);
  }
  await admin.context().close();
  await end();
});

test("above every screen about all teams stands how many reports are still missing", async () => {
  await here.fresh();
  await here.db.query("delete from app.reports where match = 'qm3' and seat like 'red%'");
  await here.db.query("delete from app.reports where match = 'qm6' and seat = 'blue1'");
  const { page, end } = await begin(here);
  await open(page, here.url + "/results/team/9974");
  await until(page, AGE, ["Updated just now."]); // all of its reports are in, and here it would read as if four were missing
  for (const address of ["/results/board", "/results"]) {
    await open(page, here.url + address);
    await until(page, AGE, ["Updated just now. 4 reports are not in yet."]);
  }
  const { red } = (await eventInfo(here.db, "2027demo"))!.matches[2]!, { blue } = (await eventInfo(here.db, "2027demo"))!.matches[5]!;
  for (const [n, team] of red.entries()) await send(here, {}, { match: "qm3", team, seat: SEATS[n]! });
  await lookAtServer(page);
  await until(page, AGE, ["Updated just now. 1 report is not in yet."]);
  await send(here, {}, { match: "qm6", team: blue[0]!, seat: "blue1" });
  await lookAtServer(page);
  await until(page, AGE, ["Updated just now."]);
  await end();
});

test("while there is nothing to see, one sentence says why and what to do", async () => {
  await here.fresh();
  await here.db.query("delete from app.reports");
  const { page, end } = await begin(here), says = async (address: string, words: string) => {
    await open(page, here.url + address);
    await until(page, CARD, [words]);
    assert.deepEqual([await page.locator("[data-question]").count(), await page.locator("h1").count()], [0, 1]);
    assert.equal(await page.locator(".facts").count(), 0, "the head does not say it a second time");
    for (const [width, height] of [[320, 568], [1280, 800]] as const) {
      await resize(page, width, height);
      assert.deepEqual(await faultsOn(page), [], address + " " + width);
    }
  };
  await open(page, here.url + "/results");
  const first = "Updated just now. No reports yet. Save the first one on the Scout screen, and it shows up here.";
  await until(page, AGE, [first]);
  const [, , , fourth] = await lines(page, "tbody tr");
  assert.equal(fourth, "9974 Not watched yet – – – – –", "whoever is at the event is on the list already");
  await says("/results/team/9974", "Nobody has reported 9974 yet. Watch it in Q3, where it plays as Blue 1.");
  await says("/results/team/9999", "There is no team 9999 at this event. Check the number.");

  await page.route("**/api/results?*", route => route.abort());
  await withEvent(here, {}, async () => {
    await says("/results", "There are no results on this phone yet. The server does not answer. Check the signal and try again.");
  });
  await page.unroute("**/api/results?*");
  await withEvent(here, { practice: true }, async () => {
    await here.db.query("delete from app.reports where event = '2027other'");
    await open(page, here.url + "/results/board");
    await until(page, AGE, ["Practice event. " + first]);
  });
  for (const slug of ["teams", "board", "picklist", "planner", "team"]) await putAway(here, slug);
  await lookAtServer(page);
  await says("/results", "There is no result screen yet. An admin can add one.");
  await end();
  const admin = await here.admin();
  await open(admin, here.url + "/results");
  await until(admin, CARD, ["There is no result screen yet. Add one in Setup."]);
  await admin.context().close();
});

test("a robot that has missed its only match, was only ranked or has an empty report is not one that nobody has reported", async () => {
  await here.fresh();
  await here.db.query("delete from app.reports");
  await send(here, {}, { match: "qm1", team: "9971", seat: "red1", outcome: "no_show" });
  await send(here, {}, { team: "9972" }, "pit"); // saved without an answer
  await send(here, { red: { 9974: { place: 1 } } }, { match: "qm3" }, "ranking");
  const { page, end } = await begin(here);
  await open(page, here.url + "/results/team/9971");
  await until(page, ".facts", ["Did not play in 1 match: Q1."]);
  for (const team of ["9972", "9974"]) {
    await open(page, here.url + "/results/team/" + team);
    await page.locator("[data-question]").first().waitFor();
    assert.equal(await page.locator(".facts").or(page.locator(CARD)).count(), 0, team);
  }
  await end();
});

test("a tile whose question is asked no more is gone, unless there are answers from this event", async () => {
  await here.fresh();
  const { page, end } = await begin(here), tiles = () => lines(page, "[data-question] .label");
  await publishNow(here, "match", (doc: FormDoc) => {
    doc.pages[0]!.items = doc.pages[0]!.items.filter(({ id }) => id !== TELEOP_ID);
    return doc;
  });
  await open(page, here.url + "/results/team/9974");
  await until(page, "[data-question=t_2c829a4ad581] .widget", ["5, 6 2 matches, no longer asked"]);
  await withEvent(here, {}, async () => {
    await send(here, {}, { event: "2027other", match: "qm1", team: "9974", seat: "red1" });
    await open(page, here.url + "/results/team/9974");
    await until(page, "[data-question=t_38c241b09a8a] .widget", ["0 1 match"]);
    assert.deepEqual((await tiles()).filter(label => label === "Teleop cycles" || label === "Big number"), []);
    assert.equal(await page.locator("[data-question=t_2c829a4ad581]").count(), 0);
  });
  await end();
});

test("whoever comes back from a team finds the screen as it was: scrolled, sorted and with the lists as far open", async () => {
  await here.fresh();
  const items: Item[] = [
    { id: "t_comments_here", type: "comments", label: "Comments", width: "full", set: { most: 2 } },
    { id: "t_table_here", type: "table", label: "Table", width: "full", set: {} },
  ];
  await publishNow(here, "board", (doc: PageDoc) => ({ ...doc, items }));
  const { page, end } = await begin(here), box = page.locator(".sideways"), body = page.locator(".screen-body");
  await open(page, here.url + "/results/board");
  await page.getByRole("button", { name: "Show 20 more" }).click();
  await page.locator("thead").getByRole("button", { name: /^Auto cycles/ }).click();
  await body.evaluate(one => one.scrollTo(0, 99_999));
  await box.evaluate(one => one.scrollTo(130, 300));
  const state = async () => ({
    page: await body.evaluate(one => one.scrollTop), table: await box.evaluate(one => [one.scrollLeft, one.scrollTop]),
    order: await lines(page, "tbody th"), comments: await page.locator("[data-question=t_comments_here] li").count(),
  });
  const before = await state();
  assert.ok([before.page, ...before.table].every(place => place > 0), JSON.stringify(before));
  for (const back of ["the arrow", "the button of the phone"]) {
    const { x, y, number } = await box.evaluate(one => { // a team that is in sight, because a finger does not scroll before it taps
      const { left, top, height } = one.getBoundingClientRect(), x = left + 30, y = top + height * 0.7;
      return { x, y, number: document.elementFromPoint(x, y)!.closest("tr")!.querySelector("b")!.textContent! };
    });
    await page.touchscreen.tap(x, y);
    await page.locator(".bumper h2", { hasText: number }).waitFor();
    assert.equal(await body.evaluate(one => one.scrollTop), 0, "the team itself begins at the top");
    if (back === "the arrow") await press(page, "Back"); else await page.goBack();
    await title(page, "Event board");
    await settled(page);
    assert.deepEqual(await state(), before, back);
  }
  await press(page, "Scout");
  await press(page, "Results");
  await title(page, "Teams");
  assert.deepEqual(await page.locator("thead th").first().getAttribute("aria-sort"), "ascending", "another table has an order of its own");
  await end();
});

/** The number of the team and the tiles, as src/server/start has them. */
const TILES: Record<string, string[]> = {
  "Teams": ["All teams"],
  "Event board": ["Reports by match", "Not in yet", "Take these to a signal", "Teleop cycles", "Latest comments"],
  "Picklist": ["Picklist"],
  "Match planner": ["Match planner"],
  "Team 9974, Team page": [
    "Team 9974", "Teleop cycles", "Auto cycles", "Teleop cycles by match", "Driver rank", "Broke down?",
    "What scouts wrote", "Everything else", "Photos",
  ],
};
test("a screen reader finds one title on every result screen, titles in the table, and a name on all that can be pressed", async () => {
  await here.fresh();
  const admin = await here.admin();
  for (const [slug, title] of [["", "Teams"], ["board", "Event board"], ["picklist", "Picklist"], ["planner", "Match planner"], ["team/9974", "Team 9974, Team page"]] as const) {
    await open(admin, here.url + "/results/" + slug);
    await admin.locator("[data-question]").first().waitFor();
    const spoken = await spokenOn(admin), titles = spoken.filter(({ role, states }) => role === "heading" && states.level === 1);
    assert.deepEqual(titles.map(({ name }) => name), [title]);
    const tiles = spoken.filter(({ role, states }) => role === "heading" && states.level === 2).map(({ name }) => name);
    assert.deepEqual(tiles, TILES[title], "and one for every tile, so that nobody has to listen to all of them");
    assert.deepEqual(spoken.filter(({ role, name }) => ["button", "link"].includes(role) && !name.trim()), [], title);
    if (title === "Teams") {
      assert.ok(spoken.some(({ role, name }) => role === "table" && name === "All teams"));
      assert.ok(spoken.some(({ role, name }) => role === "rowheader" && name.startsWith("9971")));
      assert.ok(spoken.some(({ role, name }) => role === "columnheader" && name.startsWith("Teleop cycles")));
    }
  }
  await admin.context().close();
});

test("with letters twice as large everything is still inside the screen, in every look, also the bar with its five items", async () => {
  await here.fresh();
  const admin = await here.admin(), faults: string[] = [];
  for (const [name, look] of Object.entries(looks)) {
    await publishNow(here, "look", () => look);
    for (const address of ["/results", "/results/board", "/results/picklist", "/results/planner", "/results/team/9974"]) {
      await open(admin, here.url + address);
      await admin.locator("[data-question]").first().waitFor();
      for (const width of [320, 390]) {
        await resize(admin, width, 844, "200%");
        const real = (await faultsOn(admin)).filter(({ what }) => !what.startsWith("is broken")); // at this size a word may be
        faults.push(...real.map(({ what, where }) => [name, address, width, where, what].join(" ")));
      }
    }
  }
  assert.deepEqual(faults, []);
  await admin.context().close();
});
