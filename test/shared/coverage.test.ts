// The board of the lead scout. A wrong "missing" sends somebody to look for a scout who has done everything right.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { NewResults, Row } from "../../src/shared/api.ts";
import { coverageOf, phonesToFind, type Cell, type Coverage } from "../../src/shared/coverage.ts";
import { SEATS, teamIn } from "../../src/shared/schedule.ts";
import type { EventInfo, Match, Seat } from "../../src/shared/types.ts";

const START = Date.parse("2027-03-06T15:00:00Z"), MINUTE = 60_000, at = (n: number) => START + n * 8 * MINUTE;
const timeOf = (n: number) => new Date(at(n)).toISOString();
const matches: Match[] = Array.from({ length: 10 }, (_, n) => ({
  key: "qm" + (n + 1), time: at(n) / 1000, red: ["9971", "9972", "9973"], blue: ["9974", "9975", "9976"],
}));
const event = { key: "2027test", matches, teams: [] } as unknown as EventInfo;
const seats = { red1: "Jonah", red2: "Avery", red3: "Priya", blue1: "Mia", blue2: "Theo", blue3: "Sam" };

const report = (n: number, seat: Seat, more: Partial<Row> = {}): Row => ({
  id: n + seat, number: 1, counted: true, form: "match", match: "qm" + n, team: teamIn(matches[n - 1]!, seat), seat, scout: seats[seat],
  outcome: "played", answers: {}, savedAt: timeOf(n), ...more,
});
/** All six robots of the first matches, without those that are named as "3 blue1". */
const reports = (last: number, ...without: string[]) =>
  Array.from({ length: last }, (_, n) => SEATS.filter(seat => !without.includes(n + 1 + " " + seat)).map(seat => report(n + 1, seat))).flat();
const phone = (name: string, seenAt: string): NewResults["phones"][number] => ({ name, waiting: 0, unfinished: 0, seenAt });
const board = (rows: Row[], more: Partial<Parameters<typeof coverageOf>[0]> = {}) =>
  coverageOf({ event, rows, forms: ["match"], held: [], phones: [], seats, ...more });
const words = (cells: Coverage["notIn"]) => cells.map(({ match, seat, team, state, scout }) => [match, seat, team, state, scout].join(" "));

/* ---------- which matches ---------- */

test("a match is over when two robots have a report or it has a score, whatever the plan says", () => {
  const now = board([...reports(3, "2 blue1"), report(8, "red1")]);
  assert.equal(now.played, 3, "one scout in the wrong match does not turn the board red");
  assert.deepEqual(words(now.notIn), ["qm2 blue1 9974 missing Mia"]);
  assert.equal(now.matches[4]!.cells[0]!.state, "not played");
  assert.equal(board([]).played, 0);
  const scored = { ...event, matches: matches.map((match, n) => (n === 4 ? { ...match, score: { red: 10, blue: 8 } } : match)) };
  assert.equal(board([], { event: scored }).played, 5);
});

test("when only one phone has signal, its reports show which matches are over and whom to ask for all the others", () => {
  const long = { ...event, matches: Array.from({ length: 24 }, (_, n) => ({ ...matches[0]!, key: "qm" + (n + 1), time: null })) };
  const alone = Array.from({ length: 20 }, (_, n) => report(1, "red1", { match: "qm" + (n + 1), savedAt: timeOf(n + 1) }));
  const { played, notIn } = board(alone, { event: long });
  assert.deepEqual([played, notIn.length], [18, 90], "the last two may be wrong picks");
  assert.deepEqual(words(notIn).slice(0, 2), ["qm18 red2 9972 missing Avery", "qm18 red3 9973 missing Priya"]);
  const wrong = [report(8, "red1"), report(10, "red2")];
  assert.equal(board([...reports(3), ...wrong]).played, 3, "two scouts in wrong matches do not turn the board red");
});

test("an extra form about robots never hides that a match report is missing, on the phones or not", () => {
  const extra = [2, 3, 4].flatMap(n => (["blue1", "blue3"] as const).map(seat => report(n, seat, { form: "defense", scout: "Lena" })));
  const rows = [...reports(4, "4 blue3"), ...extra];
  for (const forms of [["match"], ["match", "defense"], ["", "defense", "match"]]) { // both of them, one, or none is on the phones
    const { notIn, strange } = board(rows, { forms });
    assert.deepEqual([words(notIn), strange], [["qm4 blue3 9976 missing Sam"], []], forms.join());
  }
});

test("a match form that has taken over during the event does not make the reports on the old one missing", () => {
  const old = reports(6, "3 red1").map(row => ({ ...row, form: "old" })), twice = report(6, "blue1", { scout: "Noor" });
  const now = [twice, ...[7, 8].flatMap(n => SEATS.map(seat => report(n, seat)))];
  const held = [{ form: "old", match: "qm3", team: "9971", seat: "red1" as Seat, name: "Jonah", begun: false }];
  const { played, notIn, strange } = board([...old, ...now], { forms: ["match", "old"], held });
  assert.deepEqual([played, words(notIn), words(strange)], [8, ["qm3 red1 9971 on a phone Jonah"], ["qm6 blue1 9974 twice Mia, Noor"]]);
  assert.equal(board(old, { forms: ["", "old"] }).notIn.length, 1, "also in the evening, when no form is on the phones any more");
});

test("nobody has to watch the playoffs: they count only once somebody has reported one", () => {
  const playoffs = ["sf1m1", "sf2m1", "f1m1"].map((key): Match => ({ key, time: null, red: [], blue: [], score: { red: 1, blue: 2 } }));
  const whole = { ...event, matches: [...matches, ...playoffs] };
  const quiet = board(reports(10), { event: whole });
  assert.deepEqual([quiet.matches.length, quiet.notIn], [10, []]);
  const first = report(1, "red1", { match: "sf1m1", team: "9980" }), watched = board([...reports(10), first], { event: whole });
  assert.deepEqual([watched.matches.length, watched.played, watched.notIn.length], [13, 13, 17]);
});

test("while the schedule has no teams for a match, the number a scout has typed is right", () => {
  const unknown = { ...event, matches: [{ key: "sf1m1", time: null, red: [], blue: [] }] };
  const typed = (seat: Seat, team: string) => report(1, seat, { match: "sf1m1", team });
  const ranking = { form: "ranking", match: "sf1m1", team: null, seat: null, name: "Mia", begun: false };
  const rows = [typed("red1", "9980"), typed("red2", "9981"), typed("blue3", "9982")];
  const { matches: [match], strange, notIn } = board(rows, { event: unknown, held: [ranking] }), states = match!.cells.map(({ state }) => state);
  assert.deepEqual(states, ["in", "in", "missing", "missing", "missing", "in"], "a ranking on a phone is no report about a robot");
  assert.deepEqual([strange, notIn.length], [[], 3]);
});

test("an alliance of two robots has no third one that could be missing", () => {
  const small = { ...event, matches: matches.map(match => ({ ...match, red: match.red.slice(0, 2), blue: match.blue.slice(0, 2) })) };
  const rows = reports(2, "1 red3", "1 blue3", "2 red3", "2 blue3", "2 red1");
  assert.deepEqual(words(board(rows, { event: small }).notIn), ["qm2 red1 9971 missing Jonah"]);
});

test("without a schedule the board has the matches that somebody has reported, but not those to practice", () => {
  const rows = [...reports(2, "1 blue2"), report(1, "red1", { match: "p1" }), report(1, "red2", { match: "p1" })];
  const now = board(rows, { event: { ...event, matches: [] } });
  assert.deepEqual([now.matches.map(({ key }) => key), now.played], [["qm1", "qm2"], 2]);
  assert.deepEqual(words(now.notIn), ["qm1 blue2  missing Theo"]);
});

/* ---------- where a report is ---------- */

test("a report is looked for where it is: on a phone, on a phone that is silent, or begun and not saved", () => {
  const rows = reports(4, "4 red1", "4 red2", "4 red3", "4 blue1");
  const place = { form: "match", match: "qm4", team: "9971", seat: "red1" as Seat, name: "Jonah", begun: false };
  const held = [{ ...place, name: "Lena", begun: true }, place, { ...place, team: "9973", seat: "red3" as Seat, name: "Noor", begun: true }];
  const phones = [phone("avery ", timeOf(2)), phone("Noor", timeOf(5)), phone("Mia", timeOf(5))];
  const { notIn } = board(rows, { held, phones });
  assert.deepEqual(words(notIn), ["qm4 red1 9971 on a phone Jonah", "qm4 red2 9972 silent Avery", "qm4 red3 9973 begun Noor", "qm4 blue1 9974 missing Mia"]);
  assert.equal(notIn[1]!.since, timeOf(2));
  const twoOfMia = [phone("Mia", timeOf(1)), phone("Mia", timeOf(5))];
  assert.equal(board(rows, { phones: twoOfMia }).notIn.at(-1)!.state, "missing", "her old tablet does not matter");
  assert.equal(words(board(rows, { held: [{ ...place, seat: null }] }).notIn)[0], "qm4 red1 9971 on a phone Jonah", "the number of the robot is enough");
  assert.equal(words(board(rows, { held, phones: [phone("Noor", timeOf(2))] }).notIn)[2], "qm4 red3 9973 silent Noor", "she may have saved it since");
  assert.equal(words(board(rows, { held: held.map(one => ({ ...one, name: "" })), seats: {} }).notIn)[2], "qm4 red3 9973 begun Priya", "a scout gets no names");
  const fromPaper = [...rows, report(4, "blue2", { id: "typed in the evening", savedAt: timeOf(9) })];
  assert.equal(board(fromPaper, { phones: [phone("Mia", timeOf(5))] }).notIn.at(-1)!.state, "missing", "a report that is typed later does not make the match longer");
});

test("right after a match nobody is looked for, because the other scouts are still writing", () => {
  const rows = reports(4, "4 blue1", "4 blue2", "3 blue1"), phones = [phone("Mia", timeOf(3)), phone("Theo", timeOf(3))];
  const after = (minutes: number, all = rows) => words(board(all, { phones, asOf: at(4) + minutes * MINUTE }).notIn);
  assert.deepEqual(after(2), ["qm4 blue1 9974 being written Mia", "qm4 blue2 9975 being written Theo", "qm3 blue1 9974 missing Mia"]);
  assert.deepEqual(after(6), ["qm4 blue1 9974 silent Mia", "qm4 blue2 9975 silent Theo", "qm3 blue1 9974 missing Mia"]);
  const gap = rows.filter(({ match }) => match !== "qm3");
  assert.equal(after(2, gap).filter(line => line.startsWith("qm3") && line.includes("being written")).length, 0, "of the match before nobody writes any more");
});

test("a match without any report was over before the next one, also when nobody knows its time", () => {
  const untimed = { ...event, matches: matches.map(match => ({ ...match, time: null })) };
  const rows = reports(5).filter(({ match }) => !["qm3", "qm4"].includes(match!)), phones = [phone("Mia", timeOf(2)), phone("Theo", timeOf(6))];
  const { notIn } = board(rows, { event: untimed, phones });
  assert.deepEqual(words(notIn).filter(line => /blue[12]/.test(line)), [
    "qm4 blue1 9974 silent Mia", "qm4 blue2 9975 missing Theo", "qm3 blue1 9974 silent Mia", "qm3 blue2 9975 missing Theo",
  ]);
});

/* ---------- who has it ---------- */

test("who should have it comes from the reports around it, because the plan is only that of now", () => {
  const morning = reports(6, "3 red1", "6 red1").map(row => (row.seat === "red1" && Number(row.match!.slice(2)) < 5 ? { ...row, scout: "Noor" } : row));
  assert.deepEqual(words(board(morning).notIn), ["qm6 red1 9971 missing Jonah", "qm3 red1 9971 missing Noor"], "and the last match comes first");
  const { notIn: [early] } = board(morning.filter(row => row.seat !== "red1" || !["qm2", "qm4"].includes(row.match!)).filter(row => row.match !== "qm6"));
  assert.equal(early!.scout, "Jonah", "in Q4, because he has Q5 and the one before him had only Q1");
  const hidden = morning.map(row => ({ ...row, scout: "" }));
  assert.deepEqual(words(board(hidden, { seats: {} }).notIn), ["qm6 red1 9971 missing ", "qm3 red1 9971 missing "], "nobody but an admin sees names");
});

test("whoever has filled in a report hours later, from the video, is not asked for the others that are missing around it", () => {
  const filledIn = report(4, "red1", { scout: "Priya", savedAt: new Date(at(6) + 180 * MINUTE).toISOString() });
  assert.deepEqual(words(board([...reports(6, "4 red1", "5 red1"), filledIn]).notIn), ["qm5 red1 9971 missing Jonah"]);
});

test("when somebody else may have taken over since the last report, both are named, unless the phone of the one in the plan is silent", () => {
  const rows = reports(6, "6 red1").map(row => (row.seat === "red1" ? { ...row, scout: "Noor" } : row));
  const last = (...phones: ReturnType<typeof phone>[]) => words(board(rows, { phones }).notIn);
  assert.deepEqual(last(phone("Noor", timeOf(7)), phone("Jonah", timeOf(7))), ["qm6 red1 9971 missing Noor or Jonah"]);
  const gone = last(phone("Noor", timeOf(5)), phone("Jonah", timeOf(7)));
  assert.deepEqual(gone, ["qm6 red1 9971 missing Noor or Jonah"], "she may have gone home, and then her phone is only off");
  assert.deepEqual(last(phone("Noor", timeOf(7)), phone("Jonah", timeOf(5))), ["qm6 red1 9971 silent Jonah"]);
  assert.deepEqual(words(board(reports(1, "1 red1")).notIn), ["qm1 red1 9971 missing Jonah"], "without any report from there the plan has to do");
});

test("a tablet that has changed hands without a signal is looked for under the name that the server knows", () => {
  const rows = reports(6, "5 red1", "6 red1").map(row => (row.seat === "red1" ? { ...row, scout: "Noor" } : row)), phones = [phone("Noor", timeOf(4))];
  assert.deepEqual(words(board(rows, { phones }).notIn), ["qm6 red1 9971 silent Noor", "qm5 red1 9971 silent Noor"]);
});

test("over night the scouts change, so a phone that is off since yesterday is not to blame for a match of today", () => {
  const NIGHT = 15 * 60 * MINUTE, today = (row: Row) => Number(row.match!.slice(2)) > 5;
  const later = ({ savedAt }: Row) => new Date(Date.parse(savedAt) + NIGHT).toISOString();
  const rows = (...without: string[]) => reports(7, ...without)
    .map(row => (today(row) ? { ...row, savedAt: later(row) } : row.seat === "red1" ? { ...row, scout: "Noor" } : row));
  const phones = [phone("Noor", new Date(at(5) + 2 * MINUTE).toISOString()), phone("Jonah", new Date(at(8) + NIGHT).toISOString())];
  const missing = (...without: string[]) => words(board(rows(...without), { phones }).notIn);
  assert.deepEqual(missing("6 red1", "7 red1"), ["qm7 red1 9971 missing Jonah", "qm6 red1 9971 missing Jonah"], "he has not reported anything yet");
  assert.equal(board(rows("6 red1", "7 red1"), { seats: {} }).notIn[0]!.scout, "Noor", "without a plan she is the only one who can know");
  assert.deepEqual(missing("6 red1"), ["qm6 red1 9971 missing Jonah"]);
  assert.deepEqual(missing("5 red1"), ["qm5 red1 9971 missing Noor"], "and the last match of yesterday was hers");
});

/* ---------- what does not fit ---------- */

test("a wrong number and two reports about one robot are named, because they spoil the numbers of both robots", () => {
  const rows = [...reports(2, "2 red1", "2 red3"), report(2, "red1", { team: "9917" }), report(2, "red3", { team: "9972", scout: "Priya" })];
  const now = board(rows);
  assert.deepEqual(words(now.strange), ["qm2 red1 9971 other robot Jonah", "qm2 red2 9972 twice Avery, Priya", "qm2 red3 9973 other robot Priya"]);
  assert.deepEqual(now.strange.map(cell => cell.reports.length), [1, 2, 1]);
  assert.deepEqual(now.notIn, []);
});

test("a number that does not play in the match is named also when the right robot has a report, or it counts for another team unseen", () => {
  const now = board([...reports(2), report(2, "red1", { team: "9917", scout: "Avery" })]);
  assert.deepEqual(words(now.strange), ["qm2 red1 9971 other robot Avery"]);
  assert.deepEqual(now.strange[0]!.reports.map(({ team }) => team), ["9917", "9971"], "the wrong one first, because the words are about it");
  assert.deepEqual(now.notIn, []);
});

test("a report that says the other alliance is named, although it counts for its robot, because its number was typed in another event", () => {
  const moved = report(2, "red1", { team: "9976", scout: "Eli" }), now = board([...reports(2, "2 blue3"), moved]);
  assert.deepEqual(words(now.strange), ["qm2 blue3 9976 other side Eli"]);
  assert.deepEqual([now.notIn, now.strange[0]!.reports], [[], [moved]]);
  // A schedule that comes anew can have the robots of an alliance in another order. That is no mistake of a scout.
  assert.deepEqual(board([...reports(2, "2 red3"), report(2, "red1", { id: "x", team: "9973", scout: "Eli" })]).strange, []);
});

/* ---------- phones ---------- */

/** In March, by the clock where the event is. */
const on = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute);
const heard = (name: string, time: Date, waiting = 0) => ({ ...phone(name, time.toISOString()), waiting });
/** Every ten minutes from nine to twelve and from one to five, on the sixth and on the seventh. The fifth is for the pits. */
const plan = [6, 7].flatMap(day => [9, 10, 11, 13, 14, 15, 16].flatMap(hour =>
  [0, 10, 20, 30, 40, 50].map((minute, n): Match => ({ key: "qm" + n, time: on(day, hour, minute).getTime() / 1000, red: [], blue: [] }))));
const silent = (scout: string) => ({ state: "silent", scout }) as Cell;
/** Whose phones somebody has to find, with the missing reports that are most likely there, and whose are off since another day. */
const search = (now: Date, phones: NewResults["phones"], { notIn = [] as Cell[], matches = plan, starts = "2027-03-06" } = {}) => {
  const { found, off } = phonesToFind(phones, { starts, matches }, now.getTime(), notIn);
  return [found.map(({ name, likely }) => name + (likely ? " " + likely : "")).join(), off.map(({ name }) => name).join()];
};

test("phones that hold something come first, for sure or most likely, and each group begins with the longest silent one", () => {
  const phones = [
    heard("Ben", on(7, 9, 30)), heard("Mia", on(7, 12, 50), 2), heard("Avery", on(7, 13, 55)), heard("Priya", on(7, 9, 10)),
    heard("theo", on(7, 11, 5)), heard("Lena", on(6, 16), 1),
  ];
  assert.deepEqual(search(on(7, 14), phones, { notIn: [silent("Theo"), silent("Theo")] }), ["Lena,theo 2,Mia,Priya,Ben", ""]);
});

test("a phone that holds something is always named, also one from the event before and long before the next one", () => {
  const old = [heard("Old tablet", on(1, 14), 9), heard("Mia", on(5, 19), 1), heard("Zoe", on(1, 14))];
  assert.deepEqual(search(on(6, 10), old), ["Old tablet,Mia", ""], "nothing was on hers, and that was before this event");
  assert.deepEqual(search(on(6, 14), [heard("Theo", on(6, 13, 29), 2)], { starts: "2027-03-20", matches: [] }), ["Theo", ""]);
});

test("a phone that is off since another day stands apart, because its scout may have gone home, unless a report of hers is missing", () => {
  const phones = [heard("Zoe", on(6, 17, 5)), heard("Noor", on(6, 12, 5)), heard("Jonah", on(7, 9, 58))];
  assert.deepEqual(search(on(7, 10), phones), ["", "Noor,Zoe"]);
  assert.deepEqual(search(on(7, 10), phones, { notIn: [silent("Noor")] }), ["Noor 1", "Zoe"]);
  assert.deepEqual(search(on(7, 9, 5), phones.slice(0, 2)), ["", "Noor"], "no match was played since Zoe has sent everything");
});

test("nobody is silent during a break, because there is nothing to send", () => {
  const phones = [heard("Avery", on(7, 11, 55)), heard("Mia", on(7, 7, 45))];
  assert.deepEqual(search(on(7, 12, 58), phones), ["Mia", ""]);
  assert.deepEqual(search(on(7, 9, 5), phones.slice(1)), ["", ""]);
  assert.deepEqual(search(on(7, 14), phones), ["Mia,Avery", ""], "and an hour of matches later both are");
});

test("in the pits and without times in the schedule an hour without a word is too long", () => {
  const tablets = [heard("Tess", on(5, 15)), heard("Eli", on(5, 19, 30))];
  assert.deepEqual(search(on(5, 20), tablets), ["Tess", ""], "five hours, the day before the first match");
  assert.deepEqual(search(on(6, 8), tablets), ["", "Tess,Eli"], "and nobody reads in the morning that they have sent everything");
  const phones = [heard("Mia", on(7, 12, 30)), heard("Avery", on(7, 13, 30))];
  for (const matches of [[], plan.map(match => ({ ...match, time: null }))])
    assert.deepEqual(search(on(7, 14), phones, { matches }), ["Mia", ""]);
});
