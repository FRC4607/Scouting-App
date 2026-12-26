// Goes through every screen a scout can see, with every state a report can have, and stops at each of them.
import type { Page } from "playwright-core";
import { chipSays, choose, countAndSave, named, open, pictures, press, settled, shows, title } from "./scout.ts";
import type { Stage } from "./stage.ts";
import { losePhoto } from "./storage.ts";

/** Called on every screen, with a name for it. */
type Stop = (name: string) => Promise<void>;

/** What lies under a sheet is still there, but nobody can read or press it. */
const onlySheet = (page: Page, on: boolean) => page.evaluate(on => {
  document.querySelector("#tour")?.remove();
  const rules = ".screen { visibility: hidden } dialog[open] { visibility: visible }";
  if (on) document.head.insertAdjacentHTML("beforeend", '<style id="tour">' + rules + "</style>");
}, on);

export async function tour(here: Stage, page: Page, name: string, stop: Stop): Promise<void> {
  const at = async (screen: string) => { await settled(page); await stop(screen); };
  const sheet = async (screen: string) => {
    await settled(page);
    await page.locator("dialog").waitFor();
    await onlySheet(page, true);
    await stop(screen);
    await onlySheet(page, false);
  };

  /* joining */
  await open(page, here.url + "/open");
  await at("half a link");
  await open(page, here.url + "/open#d_1.wrong");
  await at("admin link");
  await open(page, here.url);
  await at("join");
  await page.fill("[name=code]", "WRONG-CODE");
  await page.fill("[name=name]", name);
  await press(page, "Join");
  await page.getByText("That is not the team code.").waitFor();
  await at("join, wrong code");
  await page.fill("[name=code]", "DEMO-DEMO");
  await press(page, "Join");
  await page.getByText("Open the menu of the browser").waitFor();
  await at("ready for no signal");
  await press(page, "Start scouting");
  await at("scout, which robot");
  await press(page, /^Blue 3/);
  await sheet("are you somebody else");
  await press(page, /^No, I am/);
  await at("scout, short list");
  await press(page, "Change the robot you watch");
  await sheet("which robot");
  await page.keyboard.press("Escape");

  /* a match */
  await press(page, "Different match or robot");
  await sheet("different match");
  await page.fill("[name=team]", "10234B");
  await sheet("different match, typed team");
  await press(page, "Type another match");
  await page.fill("[name=match]", "nothing");
  await press(page, /^Start/);
  await sheet("different match, typed match");
  await page.fill("[name=match]", "SF12-2");
  await press(page, /^Start/);
  await at("match form");
  await page.getByRole("button", { name: "Teleop cycles, add one" }).click();
  await press(page, "Back");
  await at("scout, not finished");
  await press(page, /^(Q|SF)\d+(?!.*finished)/);
  await press(page, "Next: Finish");
  await at("match form, finish");
  await press(page, "Change the scout");
  await sheet("another scout");
  await page.keyboard.press("Escape");
  await press(page, "Save report");
  await sheet("nothing counted");
  await press(page, "It did not play");
  await shows(page, ".said", /^Saved/);
  await at("scout, next match");
  await press(page, /^Skip/);
  await page.getByText("is skipped.").waitFor();
  await at("scout, skipped");
  await press(page, "Start scouting");
  await press(page, "Change match or robot");
  const now = await page.locator("[name=match]").evaluate(field => (field as HTMLSelectElement).selectedIndex);
  await page.selectOption("[name=match]", { index: now - 2 }); // the one that did not play
  await press(page, /^Change to/);
  await sheet("one about this already");
  await page.keyboard.press("Escape");
  await countAndSave(page, 2);
  await chipSays(page, "1 not finished"); // the first one, about SF12-2

  /* the pits, with a photo that gets lost */
  const files = await pictures(page, 2, 800, 600);
  await press(page, "Pits");
  await at("pits");
  await page.locator(".screen-body li button").nth(1).click();
  await settled(page);
  for (const tab of ["Robot", "Scoring", "Reliability", "Photos"]) {
    await press(page, tab);
    await at("pit form, " + tab);
  }
  await press(page, "Change team");
  await sheet("another team");
  await page.keyboard.press("Escape");
  await choose(page, "Intake", files);
  await page.getByRole("button", { name: "Remove photo 2, Intake" }).scrollIntoViewIfNeeded(); // a picture waits for somebody to come
  await page.locator("img[alt='photo 2, Intake']").waitFor();
  await press(page, "Save report");
  await sheet("answer missing");
  await press(page, "Keep filling in");
  await at("pit form, flagged");
  await page.context().setOffline(true);
  await press(page, "Save report");
  await press(page, "Save without it");
  await losePhoto(page, "Intake");
  await page.context().setOffline(false);
  await open(page, here.url + "/pits");
  await chipSays(page, "1 needs attention");
  await at("pits, needs attention");

  /* the ranking */
  await press(page, "Scout");
  await press(page, "Another match");
  await sheet("other match");
  await press(page, /^Start/);
  await at("ranking");
  await press(page, /^1st/);
  await press(page, "Back");

  /* my reports */
  await page.context().setOffline(true);
  await press(page, "Start scouting");
  await countAndSave(page, 1);
  await press(page, /^My reports/);
  await at("my reports");
  await press(page, "Throw away");
  await sheet("throw away");
  await press(page, "Keep it");
  await press(page, "Change name");
  await at("my reports, change name");
  await page.locator(".list a[href^='/fill/']", { hasText: "Did not play" }).click();
  await at("report, did not play");
  await press(page, "Take it back");
  await sheet("take it back");
  await press(page, "Take it back");
  await page.locator(".list a[href^='/fill/']", { hasText: "Does not count" }).click();
  await at("report, taken back");
  await press(page, "Back");
  await page.locator("[aria-label='Needs attention'] a").first().click();
  await at("report, needs attention");
  await press(page, "Take it again");
  await title(page, "Pit, Photos");
  await at("report, correcting");
  await press(page, "Back");
  await page.context().setOffline(false);
  await here.db.query("delete from app.devices where name = $1", [name]);
  await chipSays(page, "Join again to send");
  await at("my reports, join again");
  await named(page, "Scout").click();
  await at("scout, join again");
  await open(page, here.url + "/fill/nothing");
  await at("no such report");
}
