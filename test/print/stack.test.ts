// Which sheets come out of the printer, and that a stack is in order when a scout gets it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BLANK, pagesOf, stacksOf, type Sheet, type Wish } from "../../src/app/print/stack.ts";
import { SEATS } from "../../src/shared/schedule.ts";
import type { EventInfo } from "../../src/shared/types.ts";
import { eventWith } from "../help/print/forms.ts";

const event = eventWith(27), last = event.matches.length, ALL: Wish = { seat: null, from: null, to: null };
const matchesIn = (sheets: (Sheet | null)[]) => sheets.map(sheet => sheet?.match);

test("every scout gets the sheets of one seat, sorted by match, with the team of the schedule", () => {
  const stacks = stacksOf("robot", event, ALL);
  assert.deepEqual(stacks.map(stack => stack[0]!.seat), SEATS);
  for (const stack of stacks) assert.deepEqual(matchesIn(stack), event.matches.map(match => match.key));
  const { match, team, name, seat } = stacks[4]![0]!;
  assert.deepEqual([match, team, seat], ["qm1", event.matches[0]!.blue[1], "blue2"]);
  assert.equal(name, event.teams.find(one => one.number === team)!.name);
});

test("one seat gives one stack", () => {
  const stacks = stacksOf("robot", event, { ...ALL, seat: "red3" });
  assert.equal(stacks.length, 1);
  assert.ok(stacks[0]!.every(sheet => sheet.seat === "red3"));
});

test("a range has both of its ends, whichever comes first, and an end the schedule does not have any more is left out", () => {
  const range = (from: string | null, to: string | null) => matchesIn(stacksOf("robot", event, { seat: "red1", from, to })[0]!);
  assert.deepEqual(range("qm3", "qm5"), ["qm3", "qm4", "qm5"]);
  assert.deepEqual(range("qm5", "qm3"), ["qm3", "qm4", "qm5"]);
  assert.deepEqual(range("qm7", "qm7"), ["qm7"]);
  assert.deepEqual([range("qm26", null).length, range(null, "qm2").length, range("qm99", "qm2").length], [4, 2, 2]);
});

test("a form about a team gives one sheet for each team, and one about a match one for each match with its robots", () => {
  const [teams] = stacksOf("team", event, { ...ALL, from: "qm3" });
  assert.deepEqual(teams!.map(sheet => sheet.team), event.teams.map(team => team.number));
  assert.ok(teams!.every(sheet => sheet.match === null && sheet.seat === null));
  const stacks = stacksOf("match", event, { ...ALL, from: "qm2", to: "qm3" });
  assert.deepEqual(stacks.map(matchesIn), [["qm2", "qm3"]]);
  assert.deepEqual([stacks[0]![0]!.red, stacks[0]![0]!.blue], [event.matches[1]!.red, event.matches[1]!.blue]);
});

test("a match whose teams are not known yet gives a sheet with an empty line for the team", () => {
  const sheet = stacksOf("robot", event, { ...ALL, seat: "red1" })[0]!.at(-1)!;
  assert.deepEqual([sheet.match, sheet.team, sheet.name, sheet.seat], ["f1m3", null, "", "red1"]);
});

test("every stack starts on a new page, and the sheets follow each other on it", () => {
  const pages = pagesOf(stacksOf("robot", event, ALL), { perPage: 4, parts: 1 }, false);
  assert.equal(pages.length, 6 * Math.ceil(last / 4));
  for (const { places } of pages) assert.equal(new Set(places.filter(sheet => sheet).map(sheet => sheet!.seat)).size, 1);
  assert.deepEqual(matchesIn(pages[0]!.places), ["qm1", "qm2", "qm3", "qm4"]);
  assert.deepEqual(matchesIn(pages[7]!.places), ["f1m3", undefined, undefined, undefined]);
});

test("a stack that is cut all at once is in order after the piles are laid on each other", () => {
  for (const perPage of [2, 4])
    for (let count = 1; count <= 41; count++) {
      const stack = Array.from({ length: count }, (_, n) => ({ ...BLANK, match: "qm" + n }));
      const pages = pagesOf([stack], { perPage, parts: 1 }, true);
      assert.equal(pages.length, Math.ceil(count / perPage));
      const piles = Array.from({ length: perPage }, (_, place) => pages.map(page => page.places[place]!)); // what lies on top comes first
      assert.deepEqual(piles.flat().filter(sheet => sheet), stack, count + " sheets, " + perPage + " on a page");
    }
});

test("the pages of one sheet stay together", () => {
  const stack = stacksOf("team", event, ALL), pages = pagesOf(stack, { perPage: 1, parts: 3 }, false);
  assert.equal(pages.length, 3 * event.teams.length);
  const [first, second] = event.teams.map(team => team.number);
  assert.deepEqual(pages.slice(0, 4).map(page => [page.places[0]!.team, page.part]), [[first, 0], [first, 1], [first, 2], [second, 0]]);
});

test("an event without matches gives nothing to print", () => {
  const empty: EventInfo = { ...event, matches: [] };
  assert.deepEqual(pagesOf(stacksOf("robot", empty, ALL), { perPage: 4, parts: 1 }, true), []);
});
