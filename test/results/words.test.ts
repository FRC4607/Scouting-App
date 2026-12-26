// What the event board says about a report in rare cases.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Row } from "../../src/shared/api.ts";
import type { Cell } from "../../src/shared/coverage.ts";
import { STATES, timeOf } from "../../src/app/results/board.ts";

/** In March, by the clock where the event is. */
const at = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute);
const iso = (...time: Parameters<typeof at>) => at(...time).toISOString();

test("a time is that of a clock today, and a day before that", () => {
  assert.deepEqual([timeOf(iso(7, 9, 12), at(7, 14).getTime()), timeOf(iso(6, 17), at(7, 9).getTime())], ["9:12 AM", "March 6"]);
});

const says = (more: Partial<Cell>, isAdmin = true) => {
  const cell: Cell = { match: "qm1", seat: "red1", team: "9971", state: "missing", scout: "", since: null, reports: [], ...more };
  const [known, todo] = STATES[cell.state].says(cell, { isAdmin, asOf: at(7, 14).getTime() });
  return { known, todo };
};
const row = (scout: string) => ({ scout, team: "9971", savedAt: "" }) as Row;

test("the board names nobody it does not know, and never says ask to a scout", () => {
  assert.equal(says({}).known, "Missing, and nobody is planned for this robot");
  assert.equal(says({}, false).known, "Missing");
  assert.equal(says({ scout: "Noor or Jonah" }).known, "Missing. Ask Noor or Jonah");
  assert.equal(says({ state: "on a phone" }).known, "On a phone, not sent");
  assert.equal(says({ state: "twice", reports: [row("Avery"), row("Avery")] }).known, "2 reports, Avery");
  assert.equal(says({ state: "twice", reports: [row(""), row("")] }).known, "2 reports");
});

test("a report that says the other alliance is told with both seats, and who can put it right", () => {
  const { known, todo } = says({ state: "other side", seat: "blue3", team: "9982", scout: "Eli", reports: [{ ...row("Eli"), team: "9982", seat: "red3" }] });
  assert.equal(known, "The report says Red 3, the schedule has 9982 at Blue 3");
  assert.equal(todo, "It counts for this robot. An admin can correct the seat in the report.");
});

test("about a report that is here the board says who has it from when, as far as the reader may know that", () => {
  const saved = (scout: string) => says({ state: "in", scout, reports: [{ ...row(scout), savedAt: iso(7, 13, 7) }] }).todo;
  assert.deepEqual([saved("Jonah"), saved("")], ["By Jonah, saved 1:07 PM.", "Saved 1:07 PM."]);
  assert.equal(says({ state: "in", scout: "Jonah", reports: [row("Jonah")] }).todo, "By Jonah.", "one that is made up has no time");
});
