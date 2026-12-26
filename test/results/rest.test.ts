// Everything else on the screen about a team: whatever has no tile of its own stands there, so nobody can forget a question.
// In real Chrome, against the real server.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import type { FormDoc, Item, PageDoc } from "../../src/shared/types.ts";
import { faultsOn, resize } from "../help/measure.ts";
import { LONG, looks, question } from "../help/samples.ts";
import { publishNow, putAway } from "../help/screens/event.ts";
import { lines, send, until } from "../help/screens/results.ts";
import { DEFENSE_ID, lookAtServer, open } from "../help/screens/scout.ts";
import { setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

const REST = "[data-question=t_1de1814efaaa]"; // the tile of src/server/start/team.json
const LINES = REST + " :is(dl > div, section > :is(p, small), .title)";
async function openTeam(team: string): Promise<Page> {
  const page = await here.admin();
  await open(page, here.url + "/results/team/" + team);
  await page.locator(REST).waitFor();
  return page;
}
/** One more question at the end of the match form. */
const asking = (item: Item) => (doc: FormDoc): FormDoc =>
  ({ ...doc, pages: doc.pages.map((page, n) => (n ? { ...page, items: [...page.items, item] } : page)) });
/** One more tile, which shows a number. */
const showing = (id: string) => (doc: PageDoc): PageDoc =>
  ({ ...doc, items: [...doc.items, question("stat", "", { question: id }, { id: "t_one_more" })] });

test("a question without a tile stands there with what the reports say, and a form nobody has filled in about this team takes one line", async () => {
  const page = await openTeam("9974"), [title, defense, ...others] = await lines(page, LINES);
  assert.equal(title, "Match");
  assert.match(defense!, /^Defense rank [\d., ]+\d( of \d)? match(es)?, 5 is Best$/);
  assert.deepEqual(others, ["Pit: No report yet", "Ranking: No report yet"]);
  await send(here, { red: { 9974: { place: 1 } } }, { match: "qm7" }, "ranking");
  await lookAtServer(page);
  // A question that is called like its form needs no title.
  await until(page, LINES, [title!, defense!, "Pit: No report yet", "Ranking 1 1 match, 1 is best"]);
  await page.context().close();
});

test("answers from the pits stand below the title of their form in its order, and what was left empty shares one line", async () => {
  await send(here, { height: 27.5, num_bat: 6, spare_parts: true, bat_condition: LONG }, { team: "9974" }, "pit");
  const page = await openTeam("9974"), all = await lines(page, LINES), from = all.indexOf("Pit");
  assert.deepEqual(all.slice(from, from + 5), ["Pit", "Robot height 27.5 in", "Batteries 6", "Battery condition " + LONG, "Spare parts Yes"]);
  assert.match(all[from + 5]!, /^No answer to Programming language, Battery brand, Other brand, .+ and Business binder or plan$/);
  await page.context().close();
});

test("about a robot that never came one line says why there is nothing", async () => {
  await here.db.query("delete from app.reports", []);
  for (const match of ["qm1", "qm2"]) await send(here, {}, { match, seat: "red1", team: "9974", outcome: "no_show" });
  const page = await openTeam("9974");
  await until(page, LINES, ["Match: Did not play in 2 matches", "Pit: No report yet", "Ranking: No report yet"]);
  await page.context().close();
});

test("a new question shows up by itself, and one that gets a tile of its own leaves", async () => {
  const fouls = question("counter", "Fouls", {}, { column: "fouls" });
  await publishNow(here, "match", asking(fouls));
  for (const match of ["qm7", "qm8", "qm9"]) await send(here, { fouls: 2 }, { match, seat: "red1", team: "9974" });
  const page = await openTeam("9974");
  assert.ok((await lines(page, LINES)).includes("Fouls 2.0 Average of only 3 matches so far"));
  await publishNow(here, "team", showing(fouls.id));
  await page.reload();
  await page.getByRole("group", { name: "Fouls" }).waitFor();
  assert.ok(!(await lines(page, LINES)).some(line => line.startsWith("Fouls")));
  await page.context().close();
});

test("a form that is off the phones is only spoken of when somebody has filled it in at this event", async () => {
  await putAway(here, "ranking");
  const quiet = await openTeam("9974"), others = async (page: Page) => (await lines(page, LINES)).slice(2);
  assert.deepEqual(await others(quiet), ["Pit: No report yet"]);
  await quiet.context().close();
  await send(here, { num_bat: 6 }, { team: "9974" }, "pit");
  await putAway(here, "pit");
  const page = await openTeam("9974");
  assert.deepEqual((await others(page)).slice(0, 2), ["Pit", "Batteries 6"]);
  await page.context().close();
});

test("when everything has a tile it says so", async () => {
  await publishNow(here, "team", showing(DEFENSE_ID));
  await here.db.query("update app.designs set live = null where slug in ('pit', 'ranking')", []); // as if they had never been published
  const page = await openTeam("9974");
  await page.getByText("Nothing else. Every answer has its place on this screen already.").waitFor();
  await page.context().close();
});

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " long answers are readable and inside the screen, from 320 to 1280 px and with large text", async () => {
    await publishNow(here, "look", () => look);
    await publishNow(here, "match", asking(question("yesno", LONG)));
    await send(here, { other_brand: "Rhino", bat_condition: LONG, shoot_notes: LONG }, { team: "9974" }, "pit");
    const page = await openTeam("9974");
    for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800]] as const) for (const text of ["100%", "150%", "200%"]) {
      await resize(page, width, height, text);
      assert.deepEqual(await faultsOn(page), [], [name, width, text].join(" "));
    }
    await page.context().close();
  });
