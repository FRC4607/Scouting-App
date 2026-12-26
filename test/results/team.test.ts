// The screens about one team: the head with what everything else is built on, odd numbers, and the ways to a team and back.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { designFile } from "../../src/server/db/designs.ts";
import { eventInfo } from "../../src/server/db/events.ts";
import { matchName, seatName, seatOf, SEATS, teamIn } from "../../src/shared/schedule.ts";
import type { Item, PageDoc } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow, putAway, withEvent } from "../help/screens/event.ts";
import { lines, send, until } from "../help/screens/results.ts";
import { begin, lookAtServer, open, press, settled, title } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
after(() => assert.deepEqual(here.problems, []));

const HEAD = ".bumper", FACTS = ".facts", CARD = ".nothing";
const goTo = (page: Page, team: string, slug = "team") => open(page, here.url + "/results/" + slug + "/" + encodeURIComponent(team));

test("the head says in how many matches a team was watched, for which it did not turn up, and which reports are not in yet", async () => {
  await here.fresh();
  const { page, end } = await begin(here), { matches } = (await eventInfo(here.db, "2027demo"))!;
  await goTo(page, "9974");
  await until(page, HEAD, ["Team 9974 Prairie Bots"]);
  await until(page, FACTS, ["Watched in 2 matches."]);
  await send(here, {}, { match: "qm7", team: "9974", seat: "red1", outcome: "no_show" });
  await send(here, {}, { match: "qm8", team: "9974", seat: "red1", outcome: "no_show" });
  await lookAtServer(page);
  await until(page, FACTS, ["Watched in 2 matches, did not play in 2: Q7 and Q8."]);

  const its = matches.slice(8).filter(match => seatOf(match, "9974")).slice(0, 2); // over as soon as two other robots have a report
  for (const match of its) for (const seat of SEATS.filter(seat => teamIn(match, seat) !== "9974").slice(0, 2))
    await send(here, {}, { match: match.key, team: teamIn(match, seat), seat });
  await lookAtServer(page);
  const [first, second] = its.map(({ key }) => matchName(key, true));
  await until(page, FACTS, [`Watched in 2 matches, did not play in 2: Q7 and Q8. Not in yet: ${first} and ${second}.`]);
  await end();
});

test("the number of the team stays in sight while somebody reads on, and lies over everything else", async () => {
  await here.fresh();
  const { page, end } = await begin(here);
  await goTo(page, "9974");
  await page.locator("[data-question]").first().waitFor();
  await resize(page, 390, 420);
  await page.locator(".screen-body").evaluate(body => body.scrollTo(0, 400));
  const seen = await page.evaluate(() => {
    const { left, top, width, height } = document.querySelector(".bumper h2")!.getBoundingClientRect();
    const place = document.elementFromPoint(left + width / 2, top + height / 2)!, facts = document.querySelector(".facts")!;
    return { top, isOnTop: place.closest(".bumper") !== null, facts: facts.getBoundingClientRect().bottom };
  });
  assert.ok(seen.isOnTop && seen.top >= 0 && seen.top < 60 && seen.facts < 0, JSON.stringify(seen));
  await end();
});

test("a team can be called 9980B, 10234 or anything somebody has typed, and each of them has a page of its own", async () => {
  await here.fresh();
  const odd = ["9980", "9980B", "10234", "99/71", "50%?#", "Ä 1"];
  await withEvent(here, { teams: odd.slice(0, 3).map(number => ({ number, name: "Robot of " + number })), matches: [] }, async () => {
    await here.db.query("delete from app.reports where event = '2027other'");
    for (const [n, team] of odd.entries())
      await send(here, { teleop_cycles: n + 1 }, { event: "2027other", match: "qm1", team, seat: "red1" });
    const { page, end } = await begin(here);
    await open(page, here.url + "/results");
    await page.locator("tbody a").nth(5).waitFor();
    for (const [n, team] of odd.entries()) {
      await page.locator("tbody a").filter({ has: page.getByText(team, { exact: true }) }).click();
      await until(page, HEAD + " h2", ["Team " + team]);
      await until(page, "[data-question=t_2c829a4ad581] .widget", [n + 1 + " 1 match"]);
      if (n < 3) assert.deepEqual(await lines(page, HEAD), ["Team " + team + " Robot of " + team]);
      await page.goBack();
      await title(page, "Teams");
      await settled(page);
    }
    await open(page, here.url + "/results/team/%"); // an address that was cut in the middle
    await until(page, CARD, ["There is no team % at this event. Check the number."]);
    await end();
  });
});

test("for a team that nobody has reported the screen says where it plays next, and without a schedule it leads to the pits", async () => {
  await here.fresh();
  const { page, end } = await begin(here), { matches } = (await eventInfo(here.db, "2027demo"))!;
  await here.db.query("delete from app.reports where team = '9974'");
  const other = await begin(here);
  await goTo(other.page, "9974");
  const next = matches.slice(6).find(match => seatOf(match, "9974"))!, seat = seatName(seatOf(next, "9974")!);
  await until(other.page, CARD, [`Nobody has reported 9974 yet. Watch it in ${matchName(next.key, true)}, where it plays as ${seat}.`]);
  const missing = matches.slice(0, 6).filter(match => seatOf(match, "9974")).map(({ key }) => matchName(key, true));
  await until(other.page, FACTS, ["Not in yet: " + missing.join(" and ") + "."]); // that nobody has watched it is said once
  await other.end();
  await withEvent(here, { matches: matches.filter(({ key }) => key !== "qm2") }, async () => { // Q2 was played, and the schedule has lost it since
    for (const match of ["qm1", "qm2", "qm3"]) for (const seat of ["red1", "red2"] as const)
      await send(here, {}, { event: "2027other", match, team: seat === "red1" ? "9001" : "9002", seat });
    const team = teamIn(matches[3]!, "blue3")!;
    await goTo(page, team);
    await until(page, CARD, ["Nobody has reported " + team + " yet. Watch it in Q4, where it plays as Blue 3."]);
  });
  await withEvent(here, { matches: [] }, async () => {
    await send(here, {}, { event: "2027other", match: "qm1", team: "9971", seat: "red1" });
    await goTo(page, "9974");
    await until(page, CARD, ["Nobody has reported 9974 yet. Look at it in the pits."]);
  });
  await end();
});

test("several screens about one team are tabs on its page, and a number leads to the first of them", async () => {
  await here.fresh();
  const note: Item = { id: "t_note_only", type: "note", label: "Only a note", width: "full", set: {} };
  await publishNow(here, "robot", () => ({ kind: "page", title: "Robot", about: "team", items: [note] }));
  const { page, end } = await begin(here);
  await open(page, here.url + "/results");
  await page.locator("tbody a", { hasText: "9974" }).click();
  await until(page, ".tabs button", ["Team page", "Robot"]);
  await press(page, "Robot");
  await page.getByText("Only a note").waitFor();
  assert.equal(new URL(page.url()).pathname, "/results/robot/9974");
  assert.deepEqual(await lines(page, HEAD + ", .tabs [aria-current]"), ["Team 9974 Prairie Bots", "Robot"]);
  await goTo(page, "9974", "nothing");
  await until(page, ".tabs [aria-current]", ["Team page"]);

  await press(page, "Back");
  await title(page, "Teams");
  for (const slug of ["team", "robot"]) await putAway(here, slug);
  await lookAtServer(page);
  await page.locator("tbody a").first().waitFor({ state: "detached" });
  assert.equal((await lines(page, "tbody th"))[3], "9974 2 matches", "without such a screen a number is only a number");
  await end();
});

test("from every tile a tap on a team opens its page, and the way back leads to the screen it was on", async () => {
  await here.fresh();
  const { asked } = (await designFile(here.db, "board"))!, all = [...widgets.values()].filter(({ on }) => on.includes("event"));
  const items = all.map(({ type, name, settings }): Item => {
    const shows = settings.find(setting => setting.is === "question" && !setting.all);
    const set = shows?.is === "question" ? { [shows.id]: asked.find(q => shows.kinds.includes(q.kind))!.id } : {};
    return { id: "t_" + type + "_tap", type, label: name, width: "full", set };
  });
  await publishNow(here, "board", (doc: PageDoc) => ({ ...doc, items }));
  await here.db.query("delete from app.reports where match = 'qm2' and seat = 'red1'"); // so that something is missing, too
  const admin = await here.admin(), places = admin.locator("[data-question]");
  await open(admin, here.url + "/results/board");
  await places.nth(items.length - 1).waitFor();
  const tapped: string[] = [];
  for (const { id, type } of items) {
    const link = admin.locator(`[data-question=${id}] a[href^="/results/"]`).first();
    if (!(await link.count())) continue;
    const number = (await link.locator("b").innerText()).trim();
    await link.click();
    await until(admin, HEAD + " h2", ["Team " + number]);
    tapped.push(type);
    await press(admin, "Back");
    await title(admin, "Event board");
  }
  for (const type of ["bars", "table", "comments"]) assert.ok(tapped.includes(type), type + " names teams, so they are links");
  await admin.context().close();
});

test("everything on the page of a team can be read in every look, with the longest names and numbers", async () => {
  await here.fresh();
  const team = "10236F", name = "The Bolt Brigade of the Upper Mississippi River Valley and its many friends", faults: string[] = [];
  const comments = "A long comment without a single word that could be broken anywhere: " + "x".repeat(60);
  await withEvent(here, { teams: [{ number: team, name }], matches: [] }, async () => {
    await here.db.query("delete from app.reports where event = '2027other'");
    for (let n = 1; n <= 12; n++)
      await send(here, { comments }, { event: "2027other", match: `sf${n}m2`, team, seat: "red1", outcome: n % 3 ? "played" : "no_show" });
    const admin = await here.admin();
    for (const [name, look] of Object.entries(looks)) {
      await publishNow(here, "look", () => look);
      await goTo(admin, team);
      await admin.locator("[data-question]").first().waitFor();
      for (const [width, height] of [[320, 568], [390, 844], [844, 390], [1280, 800]] as const) {
        await resize(admin, width, height);
        for (const { what, where } of await faultsOn(admin)) faults.push([name, width, where, what].join(" "));
      }
    }
    await admin.context().close();
  });
  assert.deepEqual(faults, []);
});
