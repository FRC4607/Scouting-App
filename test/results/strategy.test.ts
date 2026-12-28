// Picklist and Match Planner screens: sorting, alliance-selection cross-off persistence, ourTeam toggle, and accessibility.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { faultsOn, resize } from "../help/measure.ts";
import { begin, open, press, title } from "../help/screens/scout.ts";
import { button, setup } from "../help/screens/setup.ts";

const here = setup();
beforeEach(() => here.fresh());
after(() => assert.deepEqual(here.problems, []));

test("Picklist shows blended scores, sorts columns, persists alliance-selection cross-offs across reload, and links to team pages", async () => {
  const { page, end } = await begin(here);
  await open(page, here.url + "/results/picklist");
  await title(page, "Picklist");
  await page.locator(".picklist tbody tr").first().waitFor();

  // Info strip shows demo blend (8/27 quals -> EPA 25%, COPR 22%, Prior 53%)
  await page.getByText(/EPA 25% · COPR 22% · Prior 53%/).waitFor();
  await page.getByText("8/27 quals").waitFor();
  const initialCount = await page.locator(".picklist tbody tr").count();
  assert.equal(initialCount, 18);

  // Sort by Team ascending puts 9971 first
  await page.locator(".picklist thead").getByRole("button", { name: /^Team/ }).click();
  assert.match(await page.locator(".picklist tbody th").first().innerText(), /9971/);

  // Search filters teams
  await page.getByRole("searchbox", { name: "Search teams" }).fill("9974");
  assert.equal(await page.locator(".picklist tbody tr").count(), 1);
  await page.getByRole("searchbox", { name: "Search teams" }).fill("");
  assert.equal(await page.locator(".picklist tbody tr").count(), 18);

  // Alliance-selection cross-off hides picked teams and survives reload (stored in IndexedDB)
  await page.getByRole("button", { name: "Picked (0)" }).click();
  await page.locator(".picked-grid").getByRole("button", { name: "9971", exact: true }).click();
  await page.locator(".picked-grid").getByRole("button", { name: "9972", exact: true }).click();
  await page.getByRole("button", { name: "Picked (2)" }).waitFor();
  assert.equal(await page.locator(".picklist tbody tr").count(), 16);

  // Visual check with picked panel open at 320px and 1280px
  for (const [width, height] of [[320, 568], [1280, 800]] as const) {
    await resize(page, width, height);
    assert.deepEqual(await faultsOn(page), [], "picklist open panel " + width);
  }

  await page.reload();
  await page.locator(".picklist tbody tr").first().waitFor();
  await page.getByRole("button", { name: "Picked (2)" }).waitFor();
  assert.equal(await page.locator(".picklist tbody tr").count(), 16);

  // Clear all brings everyone back
  await page.getByRole("button", { name: "Picked (2)" }).click();
  await page.getByRole("button", { name: "Clear all" }).click();
  await page.getByRole("button", { name: "Picked (0)" }).waitFor();
  assert.equal(await page.locator(".picklist tbody tr").count(), 18);

  // Team link opens the Team page
  await page.locator(".picklist tbody a", { hasText: "9974" }).first().click();
  await page.locator(".bumper h2", { hasText: "9974" }).waitFor();
  await end();
});

test("Match Planner auto-opens the next unplayed match and follows our configured team from Setup", async () => {
  const admin = await here.admin();

  // Default ourTeam is 4607 (not in 2027demo), so Planner shows all 27 matches and opens Q9 (next after 8 played)
  await open(admin, here.url + "/results/planner");
  await title(admin, "Match planner");
  await admin.locator(".match-card").first().waitFor();
  assert.equal(await admin.locator(".match-card").count(), 27);
  assert.equal(
    await admin.locator(".match-card", { has: admin.getByRole("button", { name: /^Q9/ }) }).locator(".match-body").count(),
    1,
    "Q9 auto-expands as next unplayed match",
  );

  // Set our team number in Setup to 9974 (which plays in 9 matches of 2027demo)
  await open(admin, here.url + "/setup#scouts");
  await admin.getByLabel("Our team number").fill("9974");
  await button(admin, "Save team number").click();
  await admin.getByText("Saved. Match planner highlights team 9974.").waitFor();

  // Reopen Match Planner: now filters to Team 9974 (9) with alliance pills and toggle to All matches (27)
  await open(admin, here.url + "/results/planner");
  await admin.getByRole("button", { name: "Team 9974 (9)" }).waitFor();
  assert.equal(await admin.locator(".match-card").count(), 9);
  assert.ok(await admin.locator(".match-card .pill").first().isVisible());

  for (const [width, height] of [[320, 568], [390, 844], [1280, 800]] as const) {
    await resize(admin, width, height);
    assert.deepEqual(await faultsOn(admin), [], "planner " + width);
  }

  // Toggle to All matches shows all 27
  await press(admin, "All matches (27)");
  assert.equal(await admin.locator(".match-card").count(), 27);
  await admin.context().close();
});
