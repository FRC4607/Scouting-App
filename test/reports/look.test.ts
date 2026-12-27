// Both screens for reports in every look and size, with everything on them that can be on them: big enough, readable, nothing cut off.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { faultsOn, resize } from "../help/measure.ts";
import { looks } from "../help/samples.ts";
import { publishNow } from "../help/screens/event.ts";
import { fixAs, minutesAgo, openReports, phoneOf } from "../help/screens/reports.ts";
import { press, settled, shows, TELEOP_ID } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";
import { spokenOn } from "../help/speech.ts";

const LONG = "The robot was quick on the left side, but it lost its intake after the second cycle and then only played defense. ".repeat(12).trim();
const ids: Record<string, string> = {};

const here = setup({
  async begin() {
    await here.fresh();
    const page = await here.admin(), avery = await phoneOf(here, "Maximiliana-Alexandra of Bolt Brigade"), mia = await phoneOf(here, "Mia");
    const odd = await avery.save({ teleop_cycles: 7, driver_rank: 9, comments: LONG }, { savedAt: minutesAgo(9) });
    for (const [field, value, was] of [[`answers.${TELEOP_ID}`, 8, 7], ["team", "10234B", "9978"], ["match", "sf13m2", "qm9"], ["counted", false, true]] as const) await fixAs(page, odd, field, value, was);
    await avery.correct(odd, { teleop_cycles: 9, comments: "Short" });
    await mia.save({ teleop_cycles: 2.5 }, { match: "sf13m2" });
    ids.odd = odd.id;
    ids.away = (await mia.save({ comments: LONG }, { outcome: "no_show" })).id;
    ids.pit = (await mia.save({ height: "About 20", pic_robot_full: [crypto.randomUUID()], shoot_notes: LONG }, { match: null, seat: null, team: "9971" }, "pit")).id;
    ids.ranking = (await mia.save({ red: { 9973: { place: 1 } } }, { team: null, seat: null }, "ranking")).id;
    ids.none = (await mia.save({}, { form: "d_unknown", version: "v_unknown" })).id;
    for (const phone of [avery, mia]) await phone.save({}, { event: "practice" });
    await page.context().close();
  },
});
after(() => assert.deepEqual(here.problems, []));

/** What lies under a sheet is still there, but nobody can read or press it. */
const hideBelow = (page: Page) => page.addStyleTag({ content: ".screen { visibility: hidden } dialog[open] { visibility: visible }" });

/** Every state of both screens, one after the other. */
const STATES: Record<string, (page: Page) => Promise<unknown>> = {
  "the list": page => openReports(page, here.url),
  "the wrong event": async page => {
    await page.getByLabel("Event").selectOption({ label: "Practice" });
    await button(page, "Move to Demo event").click();
  },
  "odd": page => openReports(page, here.url, ids.odd),
  "no signal": async page => {
    await page.context().setOffline(true);
    await press(page, "One more, Auto cycles");
    await shows(page, ".trouble", /^Not saved/);
  },
  "another robot": async page => {
    await page.context().setOffline(false);
    await press(page, "Change match, robot or event");
    await hideBelow(page);
  },
  "did not play": page => openReports(page, here.url, ids.away),
  "pit": page => openReports(page, here.url, ids.pit),
  "ranking": page => openReports(page, here.url, ids.ranking),
  "no form": page => openReports(page, here.url, ids.none),
};

for (const [name, look] of Object.entries(looks))
  test("in the look " + name + " everything is big enough, readable and inside the screen, from 320 to 1280 px and with large text", async () => {
    await publishNow(here, "look", () => look);
    const page = await here.admin(), faults: string[] = [];
    for (const [state, reach] of Object.entries(STATES)) {
      await resize(page, 390, 844);
      await reach(page);
      await settled(page);
      for (const [width, height] of [[320, 568], [390, 844], [768, 1024], [1280, 800]] as const)
        for (const letters of ["100%", "150%", "200%"]) {
          await resize(page, width, height, letters);
          for (const { what, where } of await faultsOn(page)) // what is typed may be longer than its box
            if (!where.startsWith("input")) faults.push([state, width, letters, where, what].join(", "));
        }
    }
    assert.deepEqual(faults, []);
    await page.context().close();
  });

test("on a laptop the history stands beside the answers, and as close to them as all cards stand to each other", async () => {
  const page = await here.admin({ viewport: { width: 1280, height: 800 } });
  await openReports(page, here.url, ids.odd);
  await shows(page, "[aria-label=History]", /^History/);
  const [right, left] = await page.evaluate(() => [document.querySelector(".question")!.getBoundingClientRect().right, document.querySelector("[aria-label=History]")!.getBoundingClientRect().left]);
  assert.equal(left! - right!, 10);
  await page.context().close();
});

test("everything that can be pressed has a name of its own, and it begins with the words on it", async () => {
  const page = await here.admin();
  for (const id of ["", ids.odd, ids.pit]) {
    await openReports(page, here.url, id);
    await shows(page, "main", /M\b/);
    await settled(page); // while a screen rests nobody can press anything on it
    const names = (await spokenOn(page)).filter(({ role }) => ["button", "link", "textbox", "searchbox", "combobox"].includes(role)).map(({ name }) => name);
    assert.ok(names.length > 10 && names.every(Boolean), names.join(" | "));
    assert.deepEqual(names.filter((name, n) => names.indexOf(name) < n), []);
  }
  await page.context().close();
});
