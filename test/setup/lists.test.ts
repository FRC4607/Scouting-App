// Teams and schedules as people type and paste them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesText, readMatches, readTeams, teamsText } from "../../src/app/setup/event/lists.ts";
import { byPlay } from "../../src/shared/schedule.ts";
import type { EventInfo, Match, Team } from "../../src/shared/types.ts";
import { dice } from "../help/dice.ts";

const weekend = { starts: "2027-03-12", ends: "2027-03-14", teams: [] as Team[] }; // Friday to Sunday
const SIX = "9971 9972 9973 9974 9975 9976", RED = ["9971", "9972", "9973"], BLUE = ["9974", "9975", "9976"];
const at = (day: number, hour: number, minute = 0) => new Date(2027, 2, day, hour, minute).getTime() / 1000;
const read = (text: string, blueFirst = false) => readMatches(text, weekend, blueFirst);
/** The reasons, by line. */
const whys = (text: string) => read(text).doubts.map(({ line, why }) => line + " " + why);

/* ---------- teams ---------- */

test("teams are read from typed lines, from a spreadsheet and from a CSV file", () => {
  const text = 'Team,Name\r\n9971 Gear Grinders\n\n9972,Iron Moose\n"9973","Voltage, Vikings"\n'
    + "9974\tPrairie Bots\tMadison\nfrc9975\nTeam 9980b - North Star";
  assert.deepEqual(readTeams(text), { doubts: [], found: [
    { number: "9971", name: "Gear Grinders" }, { number: "9972", name: "Iron Moose" }, { number: "9973", name: "Voltage, Vikings" },
    { number: "9974", name: "Prairie Bots" }, { number: "9975", name: "" }, { number: "9980B", name: "North Star" },
  ] });
});

test("a line without a team number, and a team that is there twice, are named by their line", () => {
  const { found, doubts } = readTeams("9971 Gear Grinders\nIron Moose\n9971 Again\n998033 Too long");
  assert.deepEqual(found.map(team => team.number), ["9971"]);
  assert.deepEqual(doubts.map(({ line, says, stops }) => [line, says, stops]), [
    [2, "Iron Moose", true], [3, "9971 Again", true], [4, "998033 Too long", true],
  ]);
  assert.match(doubts[0]!.why, /does not begin with a team number, such as 9980/);
  assert.match(doubts[1]!.why, /there already: 9971/);
});

/* ---------- names of matches ---------- */

test("a match can be called the way people and other programs call it", () => {
  const names: Record<string, string> = {
    "Q14": "qm14", "14": "qm14", "qm14": "qm14", "Qualification 14": "qm14", "Quals 14": "qm14", "Match 14": "qm14", "2027ilch_qm14": "qm14",
    "P3": "p3", "Practice Match 3": "p3", "E2": "ef2m1", "QF4-2": "qf4m2", "SF3": "sf3m1", "sf3m1": "sf3m1", "SF3-2": "sf3m2", "SF3–2": "sf3m2",
    "Semifinal 13": "sf13m1", "Playoff 5": "sf5m1", "F2": "f1m2", "Final 2": "f1m2", "f1m2": "f1m2", "Finals 3": "f1m3",
  };
  for (const [name, key] of Object.entries(names)) assert.deepEqual(read(name + " " + SIX), {
    found: [{ key, time: null, red: RED, blue: BLUE }], doubts: [], blueFirst: null,
  }, name);
});

test("six numbers without the name of a match are not taken for a match with five teams", () => {
  assert.deepEqual(whys(SIX), ["1 does not begin with a match, such as Q14, SF3 or F2"]);
  assert.deepEqual(whys("Round 3 " + SIX), ["1 does not begin with a match, such as Q14, SF3 or F2"]);
});

/* ---------- days and times ---------- */

test("a day counts for the lines below it, and an afternoon needs no PM", () => {
  const text = [
    "Q1 9:00 AM " + SIX, "Q2 12:50 " + SIX, "Q3 1:10 " + SIX, "Q4 Sat 9:00 " + SIX, "Q5 13:30 " + SIX, "Sunday, March 14, 2027", "8:30am Q6 " + SIX,
    "Lunch 12:00 PM", "Q7 3/13 5:00 p.m. " + SIX, "Q8 2027-03-14 9:00:00 " + SIX,
  ].join("\n");
  const { found, doubts } = read(text);
  assert.deepEqual(doubts, []);
  assert.deepEqual(found.map(match => match.time), [
    at(12, 9), at(12, 12, 50), at(12, 13, 10), at(13, 9), at(13, 13, 30), at(14, 8, 30), at(13, 17), at(14, 9),
  ]);
});

test("a time that runs backwards asks for the day instead of guessing it", () => {
  assert.deepEqual(whys("Q1 5:00 PM " + SIX + "\nQ2 9:00 " + SIX + "\nQ3 Sat 9:00 " + SIX), [
    "2 is earlier than the match above it. Write the day in front of the time, such as Sat",
  ]);
});

test("a day that is not part of the event and a time that does not exist are named", () => {
  assert.deepEqual(whys(["Q1 Wed 9:00 " + SIX, "Q2 25:00 " + SIX, "Q3 9:75 " + SIX, "Q4 13:00 PM " + SIX, "Q5 4/1 9:00 " + SIX].join("\n")), [
    "1 names a day that is not part of the event: Wed", "2 has a time that does not exist: 25:00", "3 has a time that does not exist: 9:75",
    "4 has a time that does not exist: 13:00", "5 names a day that is not part of the event: 4/1",
  ]);
});

test("a whole date is clear, also when it is outside the event, and only pointed out", () => {
  const { found, doubts } = read("Q1 2027-03-20 9:00 AM " + SIX + "\nQ2 2027-02-30 9:00 AM " + SIX);
  assert.deepEqual(found.map(match => match.time), [at(20, 9)]);
  assert.deepEqual(doubts.map(({ line, why, stops }) => [line, why, stops]), [
    [1, "is on a day that is not part of the event: 2027-03-20", false], [2, "names a day that does not exist: 2027-02-30", true],
  ]);
});

/* ---------- robots ---------- */

test("the wrong number of robots, a wrong number and a robot that plays twice are named", () => {
  const lines = ["Q1 9971 9972 9973 9974 9975", "Q2 9971 9972 9973 9974 9975 9975", "Q3 9971 9972 9973 9974 9975 99x6", "Q4 " + SIX, "Q4 " + SIX];
  assert.deepEqual(whys(lines.join("\n")), [
    "1 has 5 teams and needs 6", "2 has team 9975 twice", "3 has something that is not a team number: 99X6",
    "5 has a match that is there already: Q4",
  ]);
});

test("a schedule that is copied from the page of the official event site is read, before and after the matches have results", () => {
  const cells = (...all: string[]) => all.join("\t");
  const names = cells("Match", "Time", "Red 1", "Red 2", "Red 3", "Blue 1", "Blue 2", "Blue 3", "Red Final", "Blue Final");
  const first = cells("Qualification 1", "Fri 3/12 - 8:52 AM", ...RED, ...BLUE);
  const plain = [names, first, cells("Qualification 2", "Sat 3/13 – 1:00 PM", ...BLUE, ...RED)];
  const expected = [{ key: "qm1", time: at(12, 8, 52), red: RED, blue: BLUE }, { key: "qm2", time: at(13, 13), red: BLUE, blue: RED }];
  assert.deepEqual(read(plain.join("\n")), { found: expected, doubts: [], blueFirst: false });
  assert.deepEqual(read(plain.slice(1).join("\n")).found, expected, "also without the names of the columns");
  const played = [plain[0], plain[1] + "\t45\t9971", plain[2] + "\t\t"].join("\n");
  assert.deepEqual(read(played), { found: expected, doubts: [], blueFirst: false }, "a score is no team, not even one that looks like it");
  assert.deepEqual(whys(plain[1] + "\t45\t60"), ["1 has 8 teams and needs 6"], "without the names nobody knows what the last two are");
});

test("a line that says less than a match never disappears without a word", () => {
  assert.deepEqual(whys("Q1 Fri 9971 9972"), ["1 has 2 teams and needs 6"]);
  assert.equal(read("Q1 Fri").found.length, 1, "a match whose robots are not known yet");
});

test("a robot that is not in the list of teams is read and shown, because it may be a typing mistake", () => {
  const teams = [...RED, ...BLUE].map(number => ({ number, name: "" }));
  const { found, doubts } = readMatches("Q1 " + SIX.replace("9976", "9967"), { ...weekend, teams });
  assert.equal(found.length, 1);
  assert.deepEqual(doubts, [{ line: 1, says: "Q1 9971 9972 9973 9974 9…", why: "has a team that is not in the list of teams: 9967", stops: false }]);
});

test("the names of the columns say which alliance comes first, else the person does", () => {
  const printed = "Time Description Blue 1 Blue 2 Blue 3 Red 1 Red 2 Red 3\nFri 9:00 AM Qualification 1 " + SIX;
  assert.deepEqual([read(printed).found[0]!.red, read(printed).blueFirst], [BLUE, true]);
  assert.deepEqual([read(printed.replaceAll("Blue", "x").replaceAll("Red", "Blue").replaceAll("x", "Red")).found[0]!.red], [RED]);
  assert.deepEqual([read("Q1 " + SIX, true).found[0]!.red, read("Q1 " + SIX, true).blueFirst], [BLUE, null]);
});

test("with vs between the alliances there can be fewer or more robots, and an odd pair is pointed out", () => {
  const { found, doubts } = read("SF3 9971 9972 9973 9977 vs 9974 9975 9976\nQ2 9971 9972 vs 9974 9975\nF1 9971 vs");
  assert.deepEqual(found.map(match => [match.red.length, match.blue.length]), [[4, 3], [2, 2], [1, 0]]);
  assert.deepEqual(doubts.map(({ line, why, stops }) => [line, why, stops]), [
    [1, "has 4 robots against 3", false], [3, "has 1 robot against 0", false],
  ]);
  assert.deepEqual(whys("Q1 1 2 3 4 5 vs 6"), ["1 has more than 4 teams on one side"]);
});

/* ---------- there and back ---------- */

/** A random event with everything The Blue Alliance can know about one. */
function madeUp(seed: number): EventInfo {
  const { below, chance, pick } = dice(seed), days = below(4), starts = "2027-03-0" + (1 + below(9));
  const first = new Date(starts + "T00:00:00"), ends = new Date(first.getFullYear(), first.getMonth(), first.getDate() + days, 12);
  const names = ["", "Gear Grinders", "Sponsor & School, Inc.", "Žluťoučký kůň", "R2 - D2", "3D Printers"];
  const teams = Array.from({ length: 12 + below(30) }, (_, n) => ({ number: String(100 + n * 37) + (chance(10) ? "B" : ""), name: pick(names) }));
  const some = (n: number) => [...teams].sort(() => below(3) - 1).slice(0, n).map(team => team.number);
  const finals = ["ef1m1", "qf2m3", "sf1m1", "sf13m1", "sf13m2", "f1m1", "f1m2"];
  const keys = ["p1", "p2", ...Array.from({ length: 5 + below(60) }, (_, n) => "qm" + (n + 1)), ...finals];
  const matches = keys.filter(() => chance(90)).map((key): Match => {
    const time = chance(80) ? Math.floor(first.getTime() / 1000) + below((days + 1) * 86_400) : null, robots = some(7), red = chance(90) ? 3 : 4;
    return chance(10) ? { key, time, red: [], blue: [] } : { key, time, red: robots.slice(0, red), blue: robots.slice(red) };
  });
  const about = { key: "2027x", name: "X", starts, ends: ends.toISOString().slice(0, 10), practice: false, updatedAt: null };
  return { ...about, teams, matches: matches.sort((a, b) => byPlay(a.key, b.key)) };
}

test("whatever an event holds, its text is read back as the same teams and matches, to the minute", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const event = madeUp(seed), text = matchesText(event);
    assert.deepEqual(readTeams(teamsText(event.teams)), { found: event.teams, doubts: [] }, "seed " + seed);
    const { found, doubts } = readMatches(text, event);
    assert.deepEqual(doubts.filter(doubt => doubt.stops), [], "seed " + seed + "\n" + text);
    const toTheMinute = event.matches.map(match => ({ ...match, time: match.time && Math.floor(match.time / 60) * 60 }));
    assert.deepEqual(found, toTheMinute, "seed " + seed + "\n" + text);
  }
});

test("no text makes the reading fail, and no line is both read and refused", () => {
  const { below, pick } = dice(7);
  const words = ["Q1", "14", "SF3-2", "vs", "Fri", "9:30", "25:99", "AM", "9971", "9980B", "3/14", "2027-03-12",
    "red", "blue", "Lunch", ",", "\t", '"', "-", "–", "((", "[a-z", "%", "\u{1F600}", "0", "00000"];
  for (let n = 0; n < 5000; n++) {
    const text = Array.from({ length: 1 + below(4) }, () => Array.from({ length: below(11) }, () => pick(words)).join(" ")).join("\n");
    const matches = read(text), teams = readTeams(text), lines = text.split("\n").filter(line => line.trim()).length;
    for (const { found, doubts } of [matches, teams]) assert.ok(found.length + doubts.filter(doubt => doubt.stops).length <= lines, text);
  }
});
