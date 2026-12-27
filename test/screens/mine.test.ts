// My reports: what comes first, throwing away, another name, and a phone the server does not know any more.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { begin, chipSays, countAndSave, lookAtServer, named, press, reportsBy, scoutNext, settled, shows, title } from "../help/screens/scout.ts";
import { stage } from "../help/screens/stage.ts";
import { repeatReport } from "../help/screens/storage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

const signOut = (name: string) => here.db.query("delete from app.devices where name = $1", [name]);

test("unfinished reports come first, then waiting ones, then sent ones, each with its state", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await chipSays(page, "All sent");
  await page.context().setOffline(true);
  await scoutNext(page, 2);
  await chipSays(page, "1 waiting");
  await press(page, "Start scouting");
  await page.getByRole("button", { name: "Auto cycles, add one" }).click();
  await press(page, "Back");
  await press(page, /^My reports/);
  await settled(page);
  const titles = (await page.locator(".list h2").allInnerTexts()).map(text => text.replace(/\s+/g, " "));
  assert.deepEqual(titles, ["Not finished 1", "Waiting 1", "Sent 1"]);
  await shows(page, "[aria-label='Not finished']", /Q11 Red 2 9973 Voltage Vikings Not finished Continue Throw away$/);
  await shows(page, "[aria-label='Waiting']", /Q10 Red 2 9979 Lake Effect Waiting Try to send now$/);
  await shows(page, "[aria-label='Sent']", /Q9 Red 2 9978 Static Shock Sent$/);
  await shows(page, ".list > .words", /^Everything here is stored on this phone\./);
  await page.context().setOffline(false);
  await shows(page, ".list > .words", /^Everything you have saved is on the server\./);
  await end();
});

test("of many reports the newest twelve of a group are shown, and the rest with one tap", async () => {
  const { page, end } = await begin(here), rows = page.locator("[aria-label='Sent'] .card b");
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await chipSays(page, "All sent");
  await repeatReport(page, 14);
  await page.reload();
  await settled(page);
  await chipSays(page, "All sent");
  await press(page, /^My reports/);
  await shows(page, "[aria-label='Sent'] h2", "Sent 15");
  const newest = ["Q34", "Q33", "Q32", "Q31", "Q30", "Q29", "Q28", "Q27", "Q26", "Q25", "Q24", "Q23"];
  assert.deepEqual(await rows.allInnerTexts(), newest);
  await press(page, "Show 3 more");
  assert.deepEqual(await rows.allInnerTexts(), [...newest, "Q22", "Q21", "Q9"]);
  assert.equal(await page.getByRole("button", { name: /^Show/ }).count(), 0);
  assert.match(await page.evaluate(() => document.activeElement!.textContent!), /^\s*Q22/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 0, "only the middle of the screen scrolls");
  await end();
});

test("throwing an unfinished report away asks first, and throwing a change away leaves the saved report", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 3);
  await press(page, "Start scouting");
  await page.getByRole("button", { name: "Auto cycles, add one" }).click();
  await press(page, "Back");
  await press(page, /^My reports/);
  await press(page, "Throw away");
  await shows(page, "dialog", /^Throw this report away\? .*nobody can bring them back\. Throw it away Keep it$/);
  await press(page, "Keep it");
  await named(page, "Continue").waitFor();
  await press(page, "Throw away");
  await press(page, "Throw it away");
  await shows(page, ".said", "The report is gone.");
  assert.equal(await page.locator("[aria-label='Not finished']").count(), 0);

  await press(page, /^Q9 Red 2/);
  await press(page, "Correct this report");
  await page.getByRole("button", { name: "Teleop cycles, add one" }).click();
  await press(page, "Back");
  await press(page, "Throw away");
  await shows(page, "dialog", "Throw this change away? The report stays as you saved it. Throw it away Keep it");
  await press(page, "Throw it away");
  await chipSays(page, "All sent");
  await press(page, /^Q9 Red 2/);
  await shows(page, ".rests", /Teleop cycles 3/);
  assert.deepEqual((await reportsBy(here, name)).map(r => r.revision), [1]);
  await end();
});

test("a phone the server does not know any more goes on saving, says Join again to send, and sends everything after that", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await chipSays(page, "All sent");
  await signOut(name);
  await scoutNext(page, 2);
  await chipSays(page, "Join again to send");
  await scoutNext(page, 3);
  assert.equal((await reportsBy(here, name)).length, 1);
  await page.locator(".chip").click();
  await title(page, "My reports");
  await shows(page, ".list [aria-label='Join again']", /^Join again to send The server does not know this phone any more\. .* Nothing is lost/);
  assert.equal(await page.inputValue("[name=name]"), name);
  await page.fill("[name=code]", "DEMO-DEMO");
  await press(page, "Join again");
  await shows(page, ".said", "This phone has joined again.");
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await chipSays(page, "All sent");
  assert.deepEqual((await reportsBy(here, name)).map(r => r.answers.q_c7dba2f1fc3d), [1, 2, 3]);
  assert.equal(await page.locator("[aria-label='Join again']").count(), 0);
  await end();
});

test("a phone that joins again after a while does not stop its scout, who is filling in a form by then", async () => {
  const { page, name, end } = await begin(here), slow = Promise.withResolvers<void>(), asked = "**/api/join";
  await signOut(name);
  await lookAtServer(page);
  await page.locator(".chip", { hasText: "Join again to send" }).click();
  await title(page, "My reports");
  await page.fill("[name=code]", "DEMO-DEMO");
  await page.route(asked, async route => { await slow.promise; await route.continue(); });
  await press(page, "Join again");
  await press(page, "Scout");
  await press(page, /^Q9 /);
  await Promise.all([page.waitForResponse(asked), slow.resolve()]);
  await page.waitForTimeout(700); // it would say so and rest now
  assert.notEqual(await page.locator(".said").innerText(), "This phone has joined again.");
  await end();
});

test("a phone that has joined again after a while does not take the keyboard from somebody who types another name", async () => {
  const { page, name, end } = await begin(here), slow = Promise.withResolvers<void>();
  await signOut(name);
  await lookAtServer(page);
  await page.locator(".chip", { hasText: "Join again to send" }).click();
  await title(page, "My reports");
  await page.fill("[name=code]", "DEMO-DEMO");
  await page.route("**/api/bundle", async route => { await slow.promise; await route.continue(); });
  await press(page, "Join again");
  await page.locator("[aria-label='Join again']").waitFor({ state: "detached" });
  await press(page, "Change name");
  await page.keyboard.type("Mi");
  slow.resolve();
  await shows(page, ".said", "This phone has joined again.");
  await settled(page); // it would rest now, and then the title would have the keyboard
  await page.keyboard.type("a");
  assert.equal(await page.inputValue("[name=name]"), "Mia");
  await end();
});

test("another scout takes over the phone under another name, and the reports saved before keep theirs", async () => {
  const { page, name, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await press(page, /^My reports/);
  await chipSays(page, "All sent");
  await page.context().setOffline(true); // in the stands, where the next scout comes
  await shows(page, "[aria-label='This phone']", new RegExp("Scout: " + name + " Change name"));
  await press(page, "Change name");
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute("name")), "name", "the next thing is to type it");
  await press(page, "Keep " + name);
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Change name");
  await press(page, "Change name");
  await page.fill("[name=name]", " ");
  await press(page, "Change name");
  await page.getByRole("alert").getByText("Type your first name.").waitFor();
  await page.fill("[name=name]", name + "b");
  await press(page, "Change name");
  await shows(page, ".said", "This phone scouts for " + name + "b now.");
  await page.reload();
  await title(page, "My reports");
  await press(page, "Scout");
  await title(page, "Hi, " + name + "b");
  await scoutNext(page, 2);
  await page.context().setOffline(false);
  await chipSays(page, "All sent");
  assert.deepEqual([(await reportsBy(here, name)).length, (await reportsBy(here, name + "b")).length], [1, 1]);
  await lookAtServer(page);
  await title(page, "Hi, " + name + "b");
  assert.equal((await here.db.query("select id from app.devices where name = $1", [name + "b"])).length, 1, "Setup shows the new name");
  await end();
});

test("at the bottom stand the build of the app and the versions of the forms", async () => {
  const { page, end } = await begin(here), { build } = await (await fetch(here.url + "/health")).json() as { build: string };
  await press(page, /^My reports/);
  await shows(page, "[aria-label='This phone']", new RegExp("App build " + build + "\\. Match version 1, Pit version 1, Ranking version 1\\.$"));
  await end();
});

test("a report of another event says so, and so do the matches of today", async () => {
  const { page, end } = await begin(here);
  await press(page, /^Q9 /);
  await countAndSave(page, 1);
  await chipSays(page, "All sent");
  await here.db.query("insert into app.events (key, typed) select 'practice2', typed from app.events where key = 'practice'");
  await here.db.query("update app.settings set value = '\"practice2\"' where key = 'event'");
  await lookAtServer(page);
  await press(page, /^My reports/);
  await shows(page, "[aria-label='Sent']", /Q9 Red 2 9978 Static Shock Sent Event 2027demo$/);
  await here.db.query("update app.settings set value = '\"2027demo\"' where key = 'event'");
  await end();
});
