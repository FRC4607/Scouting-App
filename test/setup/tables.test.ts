// Tables for spreadsheets and other programs, and what the server says about backups. In real Chrome, against the real server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, beforeEach, test } from "node:test";
import type { Page } from "playwright-core";
import { saveSetting } from "../../src/server/db/settings.ts";
import { updateViews } from "../../src/server/db/views.ts";
import { button, sayYes, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

async function save(page: Page, name: string): Promise<{ name: string; lines: string[] }> {
  const [coming] = await Promise.all([page.waitForEvent("download"), button(page, name).click()]);
  return { name: coming.suggestedFilename(), lines: readFileSync(await coming.path(), "utf8").trim().split("\r\n") };
}

test("the reports of every form and event come as a file for a spreadsheet, with the names of the scouts", async () => {
  const page = await here.admin(), match = await save(page, "Match as CSV");
  assert.deepEqual([match.name, match.lines.length], ["match-2027demo.csv", 1 + 36]);
  assert.match(match.lines.join(), /"red1","Jonah"/);
  await page.getByLabel("Which event", { exact: true }).selectOption({ label: "Practice" });
  const practice = await save(page, "Match as CSV");
  assert.deepEqual([practice.name, practice.lines.length], ["match-practice.csv", 1]);
  assert.equal((await save(page, "Pit as CSV")).name, "pit-practice.csv");
  await page.context().close();
});

test("links for spreadsheets work without signing in, are shown once and can be switched off", async () => {
  const page = await here.admin({ permissions: ["clipboard-read", "clipboard-write"] });
  assert.equal(await button(page, "Switch all links off").count(), 0, "there are none yet");
  await button(page, "Make new links").click();
  await page.getByText("The ones that were made before stop working. Whoever has a link can read the tables.").waitFor();
  await sayYes(page, "Make new links");
  await button(page, "Copy the link for Match").click();
  await page.getByText("Copied").waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText()), answer = await fetch(link), text = await answer.text();
  assert.deepEqual([answer.status, text.trim().split("\r\n").length], [200, 1 + 36]);
  assert.doesNotMatch(text, /Jonah/);
  assert.equal(await page.locator("#tables .copy").count(), 3, "one for each form");
  await page.reload();
  await page.getByRole("heading", { name: "Links for a spreadsheet" }).waitFor();
  assert.equal(await page.locator("#tables .copy").count(), 0);
  await button(page, "Switch all links off").click();
  await sayYes(page, "Switch them off");
  await page.getByText("All links are off now.").waitFor();
  assert.equal(await button(page, "Switch all links off").count(), 0);
  assert.equal((await fetch(link)).status, 403);
  await page.context().close();
});

test("the way in for Tableau, Excel and Python names the real tables and no password", async () => {
  const page = await here.admin(), text = (await page.locator("#tables").textContent())!;
  const views = await here.db.query("select viewname from pg_views where schemaname = 'public' order by viewname");
  assert.deepEqual(views.map(view => view.viewname), ["match_reports", "pit_reports", "ranking_reports"]);
  assert.match(text, /match_reports, pit_reports and ranking_reports/);
  assert.match(text, /User\s*tools/);
  assert.match(text, /TOOLS_PASSWORD\. This page never shows it/);
  await page.context().close();
});

test("tables that wait are said on top and beside the explanation, in the words of the server", async t => {
  t.mock.method(console, "error", () => {}); // the log of the server
  // Something else has the name of the table, so the server cannot bring it up to date, however often it tries.
  await here.db.query("drop view public.match_reports; create table public.match_reports (); update app.designs set view_made = null");
  await updateViews(here.db);
  const page = await here.admin(), sentence = "The table match_reports could not be updated. The log of the server says why.";
  assert.equal(await page.getByText(sentence).count(), 2);
  await page.locator(".right-now").getByRole("link", { name: /Reports and tables$/ }).click();
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), "Reports and tables");
  await page.context().close();
});

test("the last backup, the last copy and what went wrong stand there", async () => {
  const page = await here.admin();
  await page.getByText("Everything is in order.").waitFor();
  const at = new Date(Date.now() - 50 * 3_600_000).toISOString();
  const problem = "The second machine cannot be reached. Phones keep their copies until it has everything.";
  await saveSetting(here.db, "backup", { at, copiedAt: null, triedAt: new Date().toISOString(), place: null, problem });
  await page.evaluate(() => dispatchEvent(new Event("online"))); // looks again at once
  await page.getByText(problem).first().waitFor();
  assert.equal(await page.getByText(problem).count(), 2);
  assert.match(await page.locator("#safety dl").innerText(), /Last backup\s+\w+ \d+ at \d+:\d\d [AP]M\s+Last copy on the second machine\s+none yet/);
  await page.context().close();
});

test("how much room the server has stands beside the backup, and when there is little of it, who can help", async () => {
  const page = await here.admin(), room = page.locator("#safety dl > div", { hasText: "Room left on the server" }), help = page.getByText("Whoever runs the server finds in its README what can be deleted");
  assert.match(await room.innerText(), /\d+(\.\d)? GB$/);
  assert.equal(await help.count(), 0);
  await page.route("**/api/admin/status", async route => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), room: 1.4e9 } });
  });
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await page.locator(".right-now").getByRole("link", { name: "The disk of the server is almost full. Only 1.4 GB are left. Safety" }).waitFor();
  assert.match(await room.innerText(), /1\.4 GB$/);
  await help.waitFor();
  await page.context().close();
});

test("uploads set aside are listed and can be read as they were sent, until somebody has looked at them", async () => {
  const mia = await here.scout("Mia"), page = await here.admin(), damaged = { report: null, hash: "", clock: "" };
  await mia("PUT", "/api/reports/" + crypto.randomUUID(), damaged);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  const line = page.locator(".right-now").getByText("1 upload was set aside, because the server could not take it as sent.");
  await line.waitFor();
  await page.locator("#safety").getByText("A report from Mia").waitFor();
  await page.locator("#safety").getByText("This is not a report.").waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /^Download it as it was sent/ }).click()]);
  assert.deepEqual(JSON.parse(readFileSync(await file.path(), "utf8")), damaged);

  await button(page, "I have looked at them").click();
  await page.locator("#safety").getByText("None. The server could take everything as it was sent.").waitFor();
  assert.equal(await line.count(), 0);
  const priya = await here.admin({ name: "Priya" }); // on another laptop
  assert.equal(await priya.getByText(/set aside, because/).count(), 0);
  for (const one of [page, priya]) await one.context().close();
});
