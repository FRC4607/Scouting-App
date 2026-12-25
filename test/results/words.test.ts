// Which phones somebody has to find, and what the event board says about a report in rare cases.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { NewResults, Row } from "../../src/shared/api.ts";
import type { Cell, Coverage } from "../../src/shared/coverage.ts";
import { phonesToFind, STATES, timeOf } from "../../src/app/results/board.ts";
import type { OnPage } from "../../src/app/results/onPage.ts";

/** In March, by the clock where the event is. */
const at = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute);
const iso = (...time: Parameters<typeof at>) => at(...time).toISOString();
type Phone = NewResults["phones"][number];
const phone = (name: string, seenAt: string, waiting = 0): Phone => ({ name, seenAt, waiting, unfinished: 0 });

/** Matches every ten minutes from nine to twelve and from one to five, on the sixth and on the seventh. */
const matches = [6, 7].flatMap(day => [9, 10, 11, 13, 14, 15, 16].flatMap(hour =>
  [0, 10, 20, 30, 40, 50].map(minute => ({ time: at(day, hour, minute).getTime() / 1000 }))));
const silent = (scout: string) => ({ state: "silent", scout }) as Cell;
const found = (now: Date, phones: Phone[], notIn: Cell[] = [], schedule: { time: number | null }[] = matches) => {
  const event = { starts: "2027-03-06", matches: schedule }, coverage = { notIn } as unknown as Coverage;
  const { found, off } = phonesToFind({ phones, results: { event }, coverage, asOf: now.getTime() } as unknown as OnPage);
  return [found.map(({ name, likely }) => name + (likely ? " " + likely : "")).join(), off];
};

test("phones that hold something come first, for sure or most likely, and each group begins with the one that is silent for longest", () => {
  const phones = [
    phone("Ben", iso(7, 9, 30)), phone("Mia", iso(7, 12, 50), 2), phone("Avery", iso(7, 13, 55)), phone("Priya", iso(7, 9, 10)),
    phone("theo", iso(7, 11, 5)), phone("Lena", iso(6, 16), 1),
  ];
  assert.deepEqual(found(at(7, 14), phones, [silent("Theo"), silent("Theo")]), ["Lena,theo 2,Mia,Priya,Ben", 0]);
});

test("a phone that was switched off in the evening is not silent, unless a report of its scout is missing", () => {
  const phones = [phone("Zoe", iso(6, 17, 5)), phone("Noor", iso(6, 12, 5)), phone("Jonah", iso(7, 9, 58))];
  assert.deepEqual(found(at(7, 10), phones), ["", 2]);
  assert.deepEqual(found(at(7, 10), phones, [silent("Noor")]), ["Noor 1", 1]);
});

test("a phone from the event before does not matter, whatever is on it", () => {
  assert.deepEqual(found(at(6, 14), [phone("Old tablet", iso(1, 14), 9), phone("Mia", iso(5, 19), 1)]), ["Mia", 0]);
});

test("nobody is silent during a break or before the first match, because there is nothing to send", () => {
  const phones = [phone("Avery", iso(7, 11, 55)), phone("Mia", iso(7, 7, 45))];
  assert.deepEqual(found(at(7, 12, 58), phones), ["Mia", 0]);
  assert.deepEqual(found(at(7, 9, 5), phones.slice(1)), ["", 0]);
  assert.deepEqual(found(at(7, 14), phones), ["Mia,Avery", 0], "and an hour of matches later both are");
});

test("without times in the schedule an hour without a word is too long", () => {
  const untimed = matches.map(() => ({ time: null })), phones = [phone("Mia", iso(7, 12, 30)), phone("Avery", iso(7, 13, 30))];
  assert.deepEqual(found(at(7, 14), phones, [], untimed), ["Mia", 0]);
  assert.deepEqual(found(at(7, 14), phones, [], []), ["Mia", 0]);
});

/* ---------- words ---------- */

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

test("about a report that was made up for the editor the board says no time, because it has none", () => {
  assert.equal(says({ state: "in", scout: "Jonah", reports: [row("Jonah")] }).todo, "By Jonah.");
});
