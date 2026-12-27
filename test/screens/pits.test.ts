// The pits: every team as a hexagon, photos that wait for signal, and a photo that is lost.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { withEvent } from "../help/screens/event.ts";
import { begin, chipSays, choose, holdPhotos, named, pictures, press, reportsBy, shows, storeApp, title } from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { losePhoto, untilStored } from "../help/screens/storage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

async function inThePits() {
  const phone = await begin(here, { seat: null });
  await press(phone.page, "Pits");
  return phone;
}
const intro = (page: Page, what: string) => shows(page, ".screen-body > .words", what);
const photoCount = async (report: string) =>
  (await here.db.query<{ id: string }>("select id from app.photos where report = $1", [report])).length;

test("the hexagons say which team is to do, started and done, and how many are done", async () => {
  const { page, name, end } = await inThePits();
  await intro(page, "0 of 18 done. Tap a team to start.");
  assert.equal(await page.getByRole("listitem").count(), 18);
  await press(page, "9971 Gear Grinders, to do");
  await press(page, "Python, Programming language");
  await press(page, "Back");
  await press(page, "9972 Iron Moose, to do");
  await press(page, "Java, Programming language");
  await press(page, "Photos");
  await press(page, "Save report");
  await shows(page, "dialog", /^Whole robot has no answer yet\./);
  await press(page, "Save without it");
  await title(page, "Pits");
  await intro(page, "1 of 18 done. Tap a team to start.");
  await named(page, "9971 Gear Grinders, started").waitFor();
  await press(page, "9972 Iron Moose, done");
  await named(page, "Correct this report").waitFor();
  await press(page, "Back");
  await chipSays(page, "1 not finished"); // 9972 is on the server, and nobody forgets 9971
  assert.deepEqual((await reportsBy(here, name)).map(r => [r.team, r.match, r.seat]), [["9972", null, null]]);
  await end();
});

test("a team that another phone has done is marked as done, and whoever taps it is told that this will be a second report", async () => {
  const { page, name, end } = await inThePits();
  await intro(page, "1 of 18 done, 1 on another phone. Tap a team to start."); // the test above has done it
  await press(page, "9972 Iron Moose, done on another phone");
  await shows(page, ".said", "Another phone has sent a report about this team. This will be a second one.");
  await press(page, "Back");
  await named(page, "9972 Iron Moose, done on another phone").waitFor(); // a form that was only looked at leaves nothing behind
  await press(page, "9972 Iron Moose, done on another phone");
  await press(page, "C++, Programming language");
  await press(page, "Photos");
  await press(page, "Save report");
  await press(page, "Save without it");
  await intro(page, "1 of 18 done. Tap a team to start.");
  await chipSays(page, "All sent");
  assert.equal((await reportsBy(here, name)).length, 1);
  await end();
});

test("a team that is not on the list is typed, joins the hexagons, and one that is on the list is not started twice", async () => {
  const { page, end } = await inThePits();
  await press(page, "Start");
  await shows(page, ".said", "Type the team number.");
  await page.fill("[name=team]", "9980 b");
  await press(page, "Start");
  await shows(page, ".rests > .bumper", "Team 9980B Pit");
  await press(page, "Java, Programming language");
  await press(page, "Back");
  await intro(page, "1 of 19 done, 1 on another phone. Tap a team to start.");
  await named(page, "9980B, started").waitFor();
  await page.fill("[name=team]", "9980b");
  await press(page, "Start");
  assert.equal(await page.getByRole("button", { name: "Java, Programming language", pressed: true }).count(), 1);
  await end();
});

test("without a list of teams the field is enough", async () => {
  await withEvent(here, { teams: [], matches: [] }, async () => {
    const { page, end } = await inThePits();
    await intro(page, "The list of teams is not here yet. Type the number of a team to start.");
    await page.fill("[name=team]", "9971");
    await press(page, "Start");
    await shows(page, ".rests > .bumper", "Team 9971 Pit");
    await end();
  });
});

test("a report with nine photos is saved without signal, waits, and arrives with all of them once there is signal again", async t => {
  const { page, name, end } = await inThePits(), files = await pictures(page, 9);
  await press(page, "9974 Prairie Bots, to do");
  await press(page, "Photos");
  await page.context().setOffline(true);
  const questions = ["Whole robot", "Drivetrain", "Intake"];
  for (const [n, question] of questions.entries()) await choose(page, question, files.slice(n * 3, n * 3 + 3));
  const from = Date.now();
  await press(page, "Save report"); // at once, while the photos are still being made smaller
  await shows(page, ".said", "Saved on this phone. It sends itself when there is signal.");
  t.diagnostic("Save waited " + (Date.now() - from) + " ms for nine photos of 12 megapixels");
  await chipSays(page, "10 waiting");
  await shows(page, "nav[aria-label=Screens]", /My reports 10( waiting)?$/);
  await press(page, /^My reports/);
  await shows(page, "[aria-label='Waiting']", /^Waiting 1 Pit 9974 Prairie Bots Waiting 9 of 9 photos not sent yet Try to send now$/);
  assert.equal((await reportsBy(here, name)).length, 0);

  await page.context().setOffline(false);
  await chipSays(page, "All sent");
  await shows(page, "[aria-label='Sent']", /^Sent 1 Pit 9974 Prairie Bots Sent 9 photos$/);
  const [report] = await reportsBy(here, name);
  assert.equal(await photoCount(report!.id), 9);
  await press(page, /^Pit 9974/);
  await press(page, "Photos");
  await page.locator("img[alt='photo 3, Whole robot']").waitFor();
  await end();
});

test("a photo for a form that another window has saved is not taken for nothing: the phone says so at once and opens the report again", async () => {
  const { page, end } = await inThePits(), other = await page.context().newPage(), [picture] = await pictures(page, 1, 800, 600);
  await press(page, "9985 Granite Gears, to do");
  await press(page, "Java, Programming language");
  await press(page, "Photos");
  await other.goto(page.url());
  await press(other, "Save report");
  await press(other, "Save without it");
  await choose(page, "Drivetrain", [picture!]);
  await shows(page, "dialog", "This form is already closed. Open the report again to change it. Open it again");
  await press(page, "Open it again");
  await page.locator("dialog").waitFor({ state: "detached" });
  await press(page, "Correct this report");
  await press(page, "Photos");
  await choose(page, "Drivetrain", [picture!]);
  await page.locator("img[alt='photo 1, Drivetrain']").waitFor();
  await end();
});

test("Save waits for all photos of one question, although they are made smaller one after the other", async () => {
  const { page, name, end } = await inThePits();
  const files = [...(await pictures(page, 2, 800, 600)), ...(await pictures(page, 1, 8000, 6000))]; // the last one takes much longer
  await press(page, "9976 North Star, to do");
  await press(page, "Photos");
  const letGo = await holdPhotos(page);
  await choose(page, "Whole robot", files);
  await named(page, "Save report").click();
  await shows(page, ".savebar", "Waiting for 3 photos");
  await letGo();
  await shows(page, ".said", "Saved on this phone.");
  await chipSays(page, "All sent");
  const [report] = await reportsBy(here, name);
  assert.equal((report!.answers.q_2bf247312325 as string[]).length, 3);
  assert.equal(await photoCount(report!.id), 3);
  await end();
});

test("photos go on being stored when the scout turns the page or leaves the form right after choosing them", async () => {
  const { page, name, end } = await inThePits(), files = await pictures(page, 4);
  await press(page, "9977 Copper Foxes, to do");
  await press(page, "Photos");
  await choose(page, "Intake", files.slice(0, 2));
  await press(page, "Robot");
  await press(page, "Java, Programming language");
  await press(page, "Photos");
  await page.locator("img[alt='photo 2, Intake']").waitFor();
  await choose(page, "Shooter", files.slice(2));
  await press(page, "Back");
  await named(page, "9977 Copper Foxes, started").waitFor();
  await untilStored(page, ({ reports }) => reports[0]!.photos.length === 4);
  await press(page, "My reports");
  await shows(page, "[aria-label='Not finished']", /^Not finished 1 Pit 9977 Copper Foxes Not finished 4 photos Continue Throw away$/);
  await press(page, "Pits");
  await press(page, "9977 Copper Foxes, started");
  await page.locator("img[alt='photo 2, Shooter']").waitFor();
  await press(page, "Save report");
  await press(page, "Save without it");
  await chipSays(page, "All sent");
  const [report] = await reportsBy(here, name);
  assert.equal(await photoCount(report!.id), 4);
  await end();
});

test("a photo that is lost is named, and Take it again opens its page with the place for it empty", async () => {
  const { page, name, end } = await inThePits(), files = await pictures(page, 3, 800, 600);
  await storeApp(page); // it is loaded anew without signal below
  await press(page, "Pits");
  await press(page, "9975 Torque Theory, to do");
  await press(page, "Photos");
  await page.context().setOffline(true);
  await choose(page, "Whole robot", files.slice(0, 1));
  await choose(page, "Intake", files.slice(1, 2));
  await press(page, "Save report");
  await shows(page, ".said", /^Saved/);
  await losePhoto(page, "Whole robot");
  await page.reload();
  await page.context().setOffline(false);
  await chipSays(page, "1 needs attention");
  await named(page, "9975 Torque Theory, needs attention").waitFor();
  await page.locator(".chip").click();
  await shows(page, "[aria-label='Needs attention']", /The photo for Whole robot is lost\. Take it again\. Take it again$/);

  await press(page, /^Pit 9975/); // the report itself offers the same
  await shows(page, ".savebar", "Take it again");
  await press(page, "Take it again");
  await title(page, "Pit, Photos");
  const place = page.locator("[data-question]", { hasText: "Whole robot" });
  assert.equal(await place.locator("figure").count(), 0, "the lost one does not take the place of the new one");
  await choose(page, "Whole robot", files.slice(2));
  await place.locator("img").first().waitFor();
  await press(page, "Save change");
  await chipSays(page, "All sent");
  await shows(page, "[aria-label='Sent']", /^Sent 1 Pit 9975 Torque Theory Sent 2 photos$/);
  const [report] = await reportsBy(here, name);
  assert.deepEqual([report!.revision, await photoCount(report!.id)], [2, 2]);
  await end();
});
