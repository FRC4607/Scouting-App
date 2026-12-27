// The first screen: the team code, the steps for an iPhone, the personal link of an admin, and what a phone needs to work without signal.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { Page } from "playwright-core";
import { makeInvite } from "../../src/server/db/people.ts";
import { join, named, open, press, shows, title } from "../help/screens/scout.ts";
import { PHONE, stage } from "../help/screens/stage.ts";

const here = stage();
after(() => assert.deepEqual(here.problems, []));

const SAFARI = "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) " + SAFARI + " Mobile/15E148 Safari/604.1";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " + SAFARI + " Safari/605.1.15";
/** As if the app was opened from the home screen of an iPhone. */
const fromHomeScreen = (page: Page) => page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));

const type = async (page: Page, code: string | null, name: string) => {
  if (code !== null) await page.fill("[name=code]", code);
  await page.fill("[name=name]", name);
};
const done = (page: Page, what: string) => page.locator("li", { hasText: what }).getByText("is done").waitFor({ state: "attached" });

/* ---------- the code ---------- */

test("a scout joins with the code in any case and a first name, sees what the phone has, and comes to the Scout screen", async () => {
  const page = await here.phone();
  await open(page, here.url);
  await title(page, "Join your team");
  assert.equal(await page.title(), "Join your team, CIS Scouting");
  assert.ok(await page.locator("header img").evaluate(logo => (logo as HTMLImageElement).naturalWidth > 0), "the logo of the team is here before anybody has joined");
  await type(page, "demodemo", " Avery ");
  await press(page, "Join");
  for (const point of ["App stored", "Forms stored", "Schedule and teams", "Room for photos"]) await done(page, point);
  await page.waitForFunction(() => document.activeElement?.tagName === "H1"); // a screen reader says who has joined, and the keyboard goes on from there
  await press(page, "Start scouting");
  await title(page, "Hi, Avery");
  await named(page, "Pits").waitFor();
  assert.equal(await page.title(), "Hi, Avery, CIS Scouting");
  await page.context().close();
});

test("a wrong code gives a sentence, keeps what was typed, and the right one works after it", async () => {
  const page = await here.phone();
  await open(page, here.url);
  await type(page, "WRONG-ONE", "Nora");
  await press(page, "Join");
  await page.getByRole("alert").getByText("That is not the team code. Check it with an admin.").waitFor();
  assert.deepEqual([await page.inputValue("[name=code]"), await page.inputValue("[name=name]")], ["WRONG-ONE", "Nora"]);
  await type(page, "DEMO DEMO", "Nora");
  await press(page, "Join");
  await page.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  await page.context().close();
});

test("a first name that another phone has already is asked about, and the second tap on the button says that it is meant", async () => {
  const first = await here.phone(), page = await here.phone();
  await join(first, here.url, "Lena");
  await open(page, here.url);
  await type(page, "DEMO-DEMO", "Lena");
  await press(page, "Join");
  await page.getByRole("alert").getByText("Another phone has the name Lena already. If that is you as well, tap the button once more.").waitFor();
  await type(page, null, "lena");
  await press(page, "Join");
  await page.getByRole("alert").getByText("Another phone has the name lena already.").waitFor(); // another word is another question
  await press(page, "Join");
  await title(page, "Hi, lena");
  for (const one of [first, page]) await one.context().close();
});

test("without signal the join screen says so and does not lose the code", async () => {
  const page = await here.phone();
  await open(page, here.url);
  await page.context().setOffline(true);
  await type(page, "DEMO-DEMO", "Eli");
  await press(page, "Join");
  await page.getByRole("alert").getByText("The server does not answer. Check the signal and try again.").waitFor();
  await page.context().setOffline(false);
  await press(page, "Join");
  await page.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  await page.context().close();
});

test("what is missing is explained, but not while the phone is still looking", async () => {
  const page = await here.phone();
  await open(page, here.url);
  await type(page, "DEMO-DEMO", "Jonah");
  await press(page, "Join");
  await page.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  assert.equal(await page.locator("li small").count(), 0, "nobody is told that the phone is full because it has not looked yet");
  await page.getByText("Open the menu of the browser and tap Install app or Add to Home screen.").waitFor();
  assert.equal(await page.locator("li small").count(), 1);
  await page.context().close();
});

/* ---------- iPhones and iPads ---------- */

for (const [name, userAgent] of [["iPhone", IPHONE], ["iPad", MAC]] as const)
  test("in the browser of an " + name + " the steps for the home screen come first, and nobody types a code there by mistake", async () => {
    const page = await here.phone({ ...PHONE, userAgent });
    if (name === "iPad") await page.addInitScript(() => {
      Object.defineProperty(navigator, "platform", { value: "MacIntel" });
      Object.defineProperty(navigator, "maxTouchPoints", { value: 5 });
    });
    await open(page, here.url);
    await title(page, "Put the app on the home screen");
    await shows(page, "ol", /Tap the Share button.*Tap Add to Home Screen.*open the app from the home screen and join/);
    assert.equal(await page.locator("input").count(), 0);
    await press(page, "Join in the browser instead");
    await page.locator("[name=code]").waitFor();
    await page.context().close();
  });

test("opened from the home screen an iPhone asks for the code, and so does a Mac in the browser", async () => {
  const phone = await here.phone({ ...PHONE, userAgent: IPHONE });
  await fromHomeScreen(phone);
  await open(phone, here.url);
  await title(phone, "Join your team");
  await phone.context().close();
  const mac = await here.phone({ userAgent: MAC });
  await open(mac, here.url);
  await title(mac, "Join your team");
  await mac.context().close();
});

/* ---------- admins ---------- */

const linkFor = async (name: string) => here.url + "/open#" + (await makeInvite(here.db, name));

test("a personal link makes a new device an admin device, and works only once", async () => {
  const link = await linkFor("Sam"), laptop = await here.phone(), other = await here.phone();
  await open(laptop, link);
  await title(laptop, "You are an admin");
  assert.equal(await laptop.locator("[name=code]").count(), 0);
  await type(laptop, null, "Sam");
  await press(laptop, "Join");
  await laptop.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  assert.equal(laptop.url(), here.url + "/", "the secret is gone from the address");
  await press(laptop, "Go to Setup");
  await named(laptop, "Setup").waitFor();
  await laptop.goBack();
  await title(laptop, "Hi, Sam");
  assert.equal(laptop.url(), here.url + "/", "and from the way back");

  await open(other, link);
  await type(other, null, "Somebody");
  await press(other, "Join");
  await other.getByRole("alert").getByText("This link was used before or is older than three days. Ask an admin for a new one.").waitFor();
  for (const page of [laptop, other]) await page.context().close();
});

test("a phone that has joined as a scout becomes an admin with a link, under the name it has", async () => {
  const page = await here.phone();
  await join(page, here.url, "Priya");
  assert.equal(await page.getByRole("link", { name: "Setup", exact: true }).count(), 0, "scouts do not see Setup");
  await page.goto("about:blank");
  await open(page, await linkFor("Priya"));
  assert.equal(await page.inputValue("[name=name]"), "Priya");
  await press(page, "Join");
  await press(page, "Go to Setup");
  await page.getByRole("link", { name: "Setup", exact: true }).waitFor();
  await page.context().close();
});

test("on a phone that has joined, a personal link counts at once, also when no download comes after it", async () => {
  const page = await here.phone();
  await join(page, here.url, "Noor");
  await page.goto("about:blank");
  await page.route("**/api/bundle", route => route.abort());
  await open(page, await linkFor("Noor"));
  await press(page, "Join");
  await press(page, "Go to Setup");
  await page.getByRole("navigation", { name: "Parts of this page" }).waitFor();
  await page.context().close();
});

test("in the app on the home screen of an iPhone, which has no address bar, an admin pastes the link instead of the code", async () => {
  const link = await linkFor("Theo"), browser = await here.phone({ ...PHONE, userAgent: IPHONE });
  await open(browser, link);
  await shows(browser, ".screen-body", /copy this link and paste it there instead of the team code/);
  await browser.context().close();
  const page = await here.phone({ ...PHONE, userAgent: IPHONE });
  await fromHomeScreen(page);
  await open(page, here.url);
  await type(page, link, "Theo");
  await press(page, "Join");
  await press(page, "Go to Setup");
  await page.getByRole("link", { name: "Setup", exact: true }).waitFor();
  await page.context().close();
});

test("another link in the same window counts, although only the part after the # is new", async () => {
  const page = await here.phone(), used = await linkFor("Mia"), fresh = await linkFor("Mia"), other = await here.phone();
  await open(other, used);
  await type(other, null, "Mia");
  await press(other, "Join");
  await other.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  await open(page, used);
  await type(page, null, "Mia");
  await press(page, "Join");
  await page.getByRole("alert").getByText("This link was used before").waitFor();
  await page.evaluate(link => { location.href = link; }, fresh);
  await press(page, "Join");
  await page.getByRole("alert").getByText("Another device has the name Mia already.").waitFor();
  await press(page, "Join");
  await page.getByRole("heading", { name: "Ready for no signal" }).waitFor();
  for (const one of [page, other]) await one.context().close();
});

test("half a link says so instead of failing later", async () => {
  const page = await here.phone();
  await open(page, here.url + "/open");
  await title(page, "This link is not complete");
  await press(page, "Go to Scout");
  await title(page, "Join your team");
  await page.context().close();
});
