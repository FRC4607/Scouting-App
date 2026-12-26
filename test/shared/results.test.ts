// What a table, a bar or a big number may say. Every rule here keeps somebody from reading more into the numbers than there is.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Design, Row } from "../../src/shared/api.ts";
import { askedIn } from "../../src/shared/form.ts";
import { questionsIn, resultsFrom, scaleOf, shownOn, wordsAbove, type Question } from "../../src/shared/results.ts";
import {
  NA, type About, type Answer, type Asked, type EventInfo, type FormDoc, type Item, type Match, type Option, type PageDoc, type Ranking,
  type Version,
} from "../../src/shared/types.ts";

const question = (id: string, kind: Asked["kind"], more: Partial<Question> = {}): Question => ({
  id, ids: [id], kind, type: "any", column: id, label: id, extra: "", words: {}, options: [], fixed: {}, since: 1, until: null,
  form: "match", title: "Match", about: "robot", ...more,
});
const OPTIONS = [{ id: "none", label: "None" }, { id: "low", label: "Level 1" }, { id: "high", label: "Level 3" }];
const pit = { form: "pit", title: "Pit", about: "team" } as const;
const ASKED = {
  cycles: question("cycles", "number"),
  driver: question("driver", "number", { type: "rating", extra: "Can’t tell", words: { low: "Weak", high: "Strong" } }),
  broke: question("broke", "yesno"), climb: question("climb", "choice", { options: OPTIONS }), words: question("words", "text"),
  height: question("height", "number", { ...pit, words: { unit: "in" } }), front: question("front", "photos", pit), drive: question("drive", "text", pit),
  rank: question("red", "ranking", { form: "ranking", title: "Ranking", label: "Ranking", about: "match", ids: ["red", "blue"] }),
};
const EVENT = { key: "2027test", teams: [{ number: "9971", name: "Gear Grinders" }, { number: "9974", name: "Prairie Bots" }], matches: [] } as unknown as EventInfo;

let number = 0;
const row = (match: string | null, team: string | null, answers: Record<string, Answer>, more: Partial<Row> = {}): Row => ({
  id: "r" + ++number, number, counted: true, form: match ? "match" : "pit", match, team, seat: null, scout: "Avery", outcome: "played",
  answers, savedAt: new Date(1.8e12 + number * 1000).toISOString(), ...more,
});
const from = (...rows: Row[]) => resultsFrom(rows, Object.values(ASKED), EVENT);
const cycles = (team: string, ...counts: (number | null)[]) => counts.map((n, at) => row("qm" + (at + 1), team, { cycles: n }));
/** The places of these teams. null: it could not play on. */
const places = (all: Record<string, 1 | 2 | 3 | null>): Ranking =>
  Object.fromEntries(Object.entries(all).map(([team, place]) => [team, place ? { place } : { place, out: true }]));
/** One report about a whole match, with the places by the id of the question. */
const rank = (match: string, answers: Record<string, Parameters<typeof places>[0]>) =>
  row(match, null, Object.fromEntries(Object.entries(answers).map(([id, all]) => [id, places(all)])), { form: "ranking" });
const say = ({ text, from: basis }: { text: string; from: string }) => text + " | " + basis;
/** A form as the server has it after it was published with these questions, one version after the other. */
function published(title: string, about: About, ...versions: Item[][]): Design {
  const docs = versions.map((items): FormDoc => ({ kind: "form", title, about, pages: [{ id: "p_1", title: "Only", items }] }));
  const asked = askedIn(docs.map((doc, n) => ({ number: n + 1, doc }) as Version<FormDoc>)), id = title.toLowerCase();
  return { id, slug: id, kind: "form", position: 1, asked, live: { doc: docs.at(-1) } } as unknown as Design;
}
const item = (id: string, type: string, label: string, set: Item["set"] = {}): Item => ({ id, type, label, width: "full", set });
/** What a line of a list says about a team: how often it was watched, the number, and what is special about it. */
const line = (all: ReturnType<typeof from>, team: string, q: Question, how?: string) => {
  const { text, note } = all.sum(team, q, how);
  return [all.watched(team).text, text, note].join(" | ");
};

test("an average is shown only when there are enough matches, and it always says how many", () => {
  const average = (...counts: (number | null)[]) => say(from(...cycles("9971", ...counts)).sum("9971", ASKED.cycles));
  assert.equal(average(4), "4 | 1 match");
  assert.equal(average(4, 7), "4, 7 | 2 matches");
  assert.equal(average(4, 7, 6), "5.7 | Average of only 3 matches so far");
  assert.equal(average(4, 7, 6, 5, 8, 6), "6.0 | Average of 6 matches");
  assert.equal(average(4, null, 6, null, null, 5), "5.0 | Average, from only 3 of 6 matches", "in half of them nobody has written one");
  assert.equal(average(-0.1, 0, 0), "0.0 | Average of only 3 matches so far", "and there is no -0.0");
  assert.equal(average(-0.2, 0, 0), "-0.1 | Average of only 3 matches so far");
});

test("a number that is no average says what it is", () => {
  const all = from(...cycles("9971", 1, 9, 2, 3, 10, 4)), ways = ["Average", "Median", "Last 3", "Highest", "Lowest", "something of a newer app"];
  assert.deepEqual(ways.map(how => say(all.sum("9971", ASKED.cycles, how))), [
    "4.8 | Average of 6 matches", "3.5 | Median of 6 matches", "5.7 | Last 3 of 6 matches", "10 | Highest of 6 matches",
    "1 | Lowest of 6 matches", "4.8 | Average of 6 matches",
  ]);
  assert.equal(say(from(...cycles("9971", 4, null, 6, 9)).sum("9971", ASKED.cycles, "Highest")), "9 | Highest, from only 3 of 4 matches");
  const timed = { ...ASKED.cycles, words: { unit: "s" } };
  assert.equal(resultsFrom(cycles("9971", 6, 7, 8), [timed], EVENT).sum("9971", timed).text, "7.0 s");
});

test("two reports on one robot in one match count as one match", () => {
  const all = from(row("qm1", "9971", { cycles: 4, broke: false }), row("qm1", "9971", { cycles: 6, broke: true }), row("qm2", "9971", { cycles: 8, broke: false }));
  assert.deepEqual(all.told("9971", ASKED.cycles), [{ match: "qm1", value: 5, text: "5", share: 0.625 }, { match: "qm2", value: 8, text: "8", share: 1 }]);
  assert.deepEqual([say(all.sum("9971", ASKED.broke)), all.sum("9971", ASKED.broke).value], ["1 of 2 | matches so far", 0.5]);
  const three = from(...[5, 5, 6].map(n => row("qm1", "9971", { cycles: n })));
  assert.equal(three.told("9971", ASKED.cycles)[0]!.text, "5.33");
});

test("matches stand in the order they are played, whenever their reports came", () => {
  const all = from(row("sf1m1", "9971", { cycles: 3 }), row("qm10", "9971", { cycles: 2 }), row("qm9", "9971", { cycles: 1 }));
  assert.deepEqual(all.told("9971", ASKED.cycles).map(({ match }) => match), ["qm9", "qm10", "sf1m1"]);
});

test("not asked, no answer, the extra button, no report and a robot that never came never look the same, and none of them is a 0", () => {
  const why = (...rows: Row[]) => from(...rows).sum("9971", ASKED.driver);
  assert.deepEqual([say(why()), why().value], ["– | No report yet", null]);
  assert.equal(why(row("qm1", "9971", { cycles: 1 })).from, "Not asked");
  assert.equal(why(row("qm1", "9971", { driver: null })).from, "No answer");
  assert.equal(why(row("qm1", "9971", { driver: NA }), row("qm2", "9971", { driver: null })).from, "Can’t tell in 1 of 2 matches");
  const twice = [row("qm1", "9971", { driver: NA }), row("qm1", "9971", { driver: NA })];
  assert.equal(why(...twice).from, "Can’t tell in 1 of 1 match", "two scouts, one match");
  assert.equal(why(row("qm1", "9971", {}, { outcome: "no_show" }), row("qm2", "9971", {}, { outcome: "no_show" })).from, "Did not play in 2 matches");
  assert.equal(say(why(row("qm1", "9971", { driver: NA }), row("qm2", "9971", { driver: 4 }))), "4 | 1 of 2 matches, 5 is Strong", "the extra button is not a number");
  assert.equal(from(row("qm1", "9971", { cycles: 0 })).sum("9971", ASKED.cycles).text, "0");
});

test("whoever only taps Yes does not make a robot perfect", () => {
  const all = from(...[true, null, null, null].map((broke, n) => row("qm" + (n + 1), "9971", { broke })), ...[true, true, true, false].map((broke, n) => row("qm" + (n + 1), "9974", { broke })));
  assert.deepEqual([say(all.sum("9971", ASKED.broke)), all.sum("9971", ASKED.broke).value], ["1 of 4 | matches, no answer in 3", 0.25]);
  assert.equal(say(all.sum("9974", ASKED.broke)), "3 of 4 | matches so far");
  assert.deepEqual(all.ranked(ASKED.broke).map(({ number, isFew }) => [number, isFew]), [["9974", false], ["9971", false]],
    "it was asked in four matches, so nobody may read that it stands on fewer than three");
});

test("a robot that did not turn up has no zeros in its average, and everybody can see that it was missing", () => {
  const all = from(...cycles("9971", 4, 6, 8), row("qm4", "9971", { cycles: 0 }, { outcome: "no_show" }));
  assert.equal(all.sum("9971", ASKED.cycles).text, "6.0");
  assert.deepEqual(all.watched("9971"), { played: ["qm1", "qm2", "qm3"], missed: ["qm4"], text: "3 matches, did not play in 1" });
  const disagree = from(row("qm1", "9971", { cycles: 2 }), row("qm1", "9971", {}, { outcome: "no_show" }));
  assert.deepEqual(disagree.watched("9971"), { played: ["qm1"], missed: [], text: "1 match" });
  assert.deepEqual([all.watched("9974").text, from(row("qm1", "9974", {}, { outcome: "no_show" })).watched("9974").text], ["Not watched yet", "Did not play in 1 match"]);
});

test("practice matches count only until there is a real one, and stay in the bars", () => {
  const practice = [row("p1", "9971", { cycles: 0 }), row("p2", "9971", { cycles: 1 })], real = cycles("9971", 9, 10, 11);
  assert.equal(say(from(...practice).sum("9971", ASKED.cycles)), "0, 1 | 2 matches");
  assert.equal(say(from(...practice, ...real).sum("9971", ASKED.cycles)), "10.0 | Average of only 3 matches so far");
  assert.equal(from(...practice, ...real).watched("9971").text, "3 matches");
  assert.equal(from(...practice, ...real).told("9971", ASKED.cycles).length, 5);
  const unsure = [...practice, ...real].map(one => ({ ...one, answers: { driver: NA } }));
  assert.equal(from(...unsure).sum("9971", ASKED.driver).from, "Can’t tell in 3 of 3 matches");
  const empty = real.map(one => ({ ...one, answers: { cycles: null } }));
  assert.equal(say(from(...practice, ...empty).sum("9971", ASKED.cycles)), "– | No answer", "also when the real ones have no answer");
});

test("for a robot that did not turn up for its first real match practice no longer counts, and all count its matches the same way", () => {
  const practice = [3, 4, 5].map((n, at) => row("p" + (at + 1), "9971", { cycles: n })), tried = rank("p1", { red: { 9971: 1, 9973: 2 } });
  const out = (match: string, team: string) => row(match, team, {}, { outcome: "no_show" });
  const all = from(...practice, out("qm1", "9971"), out("p1", "9972"), out("qm1", "9972"), tried);
  for (const team of ["9971", "9972"])
    assert.deepEqual([all.watched(team), say(all.sum(team, ASKED.cycles))], [
      { played: [], missed: ["qm1"], text: "Did not play in 1 match" }, "– | Did not play in 1 match",
    ], team);
  assert.equal(all.told("9971", ASKED.cycles).length, 3, "the bars show them all the same");
  assert.deepEqual(["9971", "9973"].map(team => say(all.sum(team, ASKED.rank))), ["– | No report yet", "2 | 1 match, 1 is best"]);
  const later = from(tried, rank("qm1", { red: { 9973: 3 } }));
  assert.equal(say(later.sum("9973", ASKED.rank)), "3 | 1 match, 1 is best", "a robot that was only ranked had its first real match, too");
});

test("a choice says what was picked most and can be sorted, and a text is the last one", () => {
  const all = from(...["low", "high", "high"].map((climb, n) => row("qm" + (n + 1), "9971", { climb, words: n ? "Note " + n : null })), row("qm1", "9974", { climb: "none" }));
  assert.deepEqual([say(all.sum("9971", ASKED.climb)), all.sum("9971", ASKED.climb).value], ["Level 3 | 2 of 3 matches", 5 / 3]);
  assert.deepEqual([say(all.sum("9971", ASKED.words)), all.sum("9971", ASKED.words).value], ["Note 2 | The last of 2", null]);
  assert.deepEqual(all.ranked(ASKED.climb).map(team => team.number), ["9971", "9974"]);
  const both = [row("qm1", "9971", { climb: "high" }), row("qm1", "9971", { climb: "none" })];
  for (const rows of [both, both.toReversed()]) assert.equal(from(...rows).told("9971", ASKED.climb)[0]!.text.split("; ").sort().join(), "Level 3,None", "two scouts who disagree both stand there");
});

test("an option that is no longer offered keeps its place, so whoever has never climbed stays behind all others", () => {
  const [none, low, middle, high] = ["None", "Level 1", "Level 2", "Level 3"].map((label, n): Option => ({ id: "o_" + n, label }));
  const climb = (...options: Option[]): Item[] => [{ ...item("climb", "choice", "Climb"), options }];
  const next = climb(low!, { id: "o_new", label: "Low bar" }, high!);
  const [q] = questionsIn([published("Match", "robot", climb(none!, low!, middle!, high!), next)]) as [Question];
  const rows = Object.entries({ 9971: none, 9972: low, 9973: middle, 9974: high }).flatMap(([team, option]) =>
    ["qm1", "qm2", "qm3"].map(match => row(match, team, { climb: option!.id })));
  const order = resultsFrom(rows, [q], EVENT).ranked(q).map(({ number, text }) => number + ": " + text);
  assert.deepEqual(order, ["9974: Level 3", "9973: Level 2", "9972: Level 1", "9971: None"]);
});

test("in the pits the newest look counts, also after somebody has corrected an older report, and of photos all do", () => {
  const first = row(null, "9971", { height: 30, front: ["a"] }), second = row(null, "9971", { height: 28.5, front: null }), third = row(null, "9971", { height: null, front: ["b", "c"] });
  const all = from({ ...first, number: 1000 }, second, third);
  assert.deepEqual([say(all.sum("9971", ASKED.height)), all.sum("9971", ASKED.height).value], ["28.5 in | From the pits", 28.5]);
  assert.deepEqual(all.told("9971", ASKED.front)[0]!.value, ["b", "c", "a"]);
  assert.equal(all.sum("9971", ASKED.front).text, "3 photos");
});

test("a ranking is about the teams in the answer, in red and in blue, and 1 is best", () => {
  const all = from(
    rank("qm1", { red: { 9971: 1, 9974: 3 } }), rank("qm2", { blue: { 9971: 2, 9974: 3 } }), rank("qm3", { red: { 9971: 1, 9974: null } }),
    rank("qm4", { blue: { 9974: 3 } }),
  );
  assert.equal(say(all.sum("9971", ASKED.rank)), "1.3 | Average of only 3 matches so far, 1 is best");
  assert.equal(say(all.sum("9974", ASKED.rank)), "3.0 | Average, from only 3 of 4 matches, 1 is best, could not play on in 1");
  assert.deepEqual(all.ranked(ASKED.rank).map(team => team.number), ["9971", "9974"]);
  assert.deepEqual(all.ranked(ASKED.rank, "Average", true).map(team => team.number), ["9974", "9971"], "turned round");
  assert.deepEqual(all.told("9971", ASKED.rank).map(({ share }) => Math.round(share * 3)), [3, 2, 3], "a first place has the longest bar");
  assert.equal(all.question("blue"), ASKED.rank);
});

test("the best place of a ranking is the highest one, and the words say Best and Worst", () => {
  const all = from(...([1, 1, 1, 3] as const).map((place, n) => rank("qm" + (n + 1), { red: { 9971: place, 9972: 2 } })));
  const ways = ["Highest", "Lowest", "Median", "Last 3"].map(how => say(all.sum("9971", ASKED.rank, how)));
  assert.deepEqual(ways, [
    "1 | Best of only 4 matches so far, 1 is best", "3 | Worst of only 4 matches so far, 1 is best",
    "1.0 | Median of only 4 matches so far, 1 is best", "1.7 | Last 3 of only 4 matches so far, 1 is best",
  ]);
  const order = (how: string) => all.ranked(ASKED.rank, how).map(({ number, text }) => number + ": " + text);
  assert.deepEqual([order("Highest"), order("Lowest")], [["9971: 1", "9972: 2"], ["9972: 2", "9971: 3"]]);
  assert.deepEqual([wordsAbove(ASKED.rank, "Highest"), wordsAbove(ASKED.rank, "Lowest")], ["Best, 1 is best", "Worst, 1 is best"]);
});

test("every pair of rankings on a form is a question of its own, and what is no longer asked never counts for what is", () => {
  const pair = (n: string, words: string) => ["red", "blue"].map(side => item(side + n, "ranking", words + ", " + side, { side }));
  const strength = pair("", "Strength"), defense = pair("2", "Defense"), mixed = [strength[0]!, defense[0]!, strength[1]!, defense[1]!];
  const [first, second] = questionsIn([published("Ranking", "match", mixed)]) as [Question, Question];
  assert.deepEqual([first, second].map(({ ids, label }) => [ids.join(), label]), [
    ["red,blue", "Strength, red / Strength, blue"], ["red2,blue2", "Defense, red / Defense, blue"],
  ]);
  const both = [1, 2, 3, 4].map(n => rank("qm" + n, { red: { 9971: 1, 9973: 3 }, red2: { 9971: 3, 9973: 1 } }));
  const all = resultsFrom(both, [first, second], EVENT);
  const order = (q: Question) => all.ranked(q).map(({ number, text }) => number + ": " + text);
  assert.deepEqual([order(first), order(second)], [["9971: 1.0", "9973: 3.0"], ["9973: 1.0", "9971: 3.0"]]);

  const [now, old] = questionsIn([published("Ranking", "match", strength, defense)]) as [Question, Question];
  assert.deepEqual([now, old].map(({ ids, until }) => [ids.join(), until]), [["red2,blue2", null], ["red,blue", 1]]);
  const before = [1, 2, 3].map(n => rank("qm" + n, { red: { 9971: 1 } }));
  const after = [4, 5, 6].map(n => rank("qm" + n, { red2: { 9971: 3 } })), three = "Average of only 3 matches";
  const says = (rows: Row[]) => [now, old].map(q => say(resultsFrom(rows, [now, old], EVENT).sum("9971", q)));
  assert.deepEqual(says(before), ["– | No report yet", "1.0 | " + three + ", 1 is best, no longer asked"], "it starts empty");
  assert.deepEqual(says([...before, ...after]), ["3.0 | " + three + " so far, 1 is best", "1.0 | " + three + ", 1 is best, no longer asked"]);
  const [alone] = questionsIn([published("Ranking", "match", strength.slice(0, 1))]);
  assert.deepEqual([alone!.ids, alone!.label], [["red"], "Strength, red"], "a form that ranks only red does not speak for blue");
});

test("a number, a yes or no and a choice about a whole match say nothing about a team, so no tile offers them", () => {
  const about = questionsIn([published("Ranking", "match", [
    item("red", "ranking", "Red alliance", { side: "red" }), item("fuel", "counter", "Fuel in the hub"),
    item("again", "yesno", "Was it replayed?"), item("why", "text", "What happened"),
  ])]);
  assert.deepEqual(about.map(({ id }) => id), ["red", "why"]);
});

test("one good match does not lead the list: teams with few matches stand behind all others", () => {
  const all = from(...cycles("9971", 4, 4, 4), row("qm1", "9980B", { cycles: 9 }), row("qm1", "9974", { cycles: null }), ...cycles("9975", 4, 4, 4, 4));
  assert.deepEqual(all.ranked(ASKED.cycles).map(({ number, name, value, isFew }) => [number, name, value, isFew]), [
    ["9975", "", 4, false], ["9971", "Gear Grinders", 4, false], ["9980B", "", 9, true],
  ], "of two that are equal the one with more matches comes first");
  assert.ok(all.ranked(ASKED.height).every(({ isFew }) => !isFew), "in the pits one look is enough");
  assert.deepEqual(all.ranked(ASKED.cycles, "Highest", true).map(team => team.number), ["9975", "9971", "9980B"]);
});

test("a team has a place among all others, equal teams share it, and few matches have none", () => {
  const counts = { 9971: [6, 6, 6], 9972: [5, 6, 7], 9973: [8, 8, 8], 9974: [2, 2, 2], 9975: [9] };
  const all = from(...Object.entries(counts).flatMap(([team, those]) => cycles(team, ...those)));
  const order = all.ranked(ASKED.cycles).map(({ number, place }) => number + " " + place);
  assert.deepEqual(order, ["9973 1", "9971 2", "9972 2", "9974 4", "9975 0"]);
  assert.deepEqual([...Object.keys(counts), "9976"].map(team => all.place(team, ASKED.cycles)), [
    "2nd highest of 4", "2nd highest of 4", "the highest of 4", "4th highest of 4", "", "",
  ]);
  assert.equal(all.place("9972", ASKED.cycles, "Highest"), "2nd highest of 4", "7 is less than 8");
  const same = from(...cycles("9971", 0.4, 0.1, 0.1), ...cycles("9972", 0.1, 0.1, 0.4), ...cycles("9973", 0.2, 0.2, 0.2));
  assert.deepEqual(same.ranked(ASKED.cycles).map(({ place }) => place), [1, 1, 1], "a computer adds them up to three different sums");
  const both = ["9971", "9972"].flatMap(team => ["qm1", "qm2", "qm3"].map(match => row(match, team, { broke: true, climb: "high" })));
  assert.deepEqual([ASKED.broke, ASKED.climb].map(q => from(...both).place("9971", q)), ["", ""]);
  assert.equal(from(...cycles("9971", 1, 2, 3)).place("9971", ASKED.cycles), "", "alone it would be the first and the last");

  const ranks = from(...["qm1", "qm2", "qm3"].map(match => rank(match, { red: { 9971: 2, 9972: 1, 9973: 3 } })));
  assert.deepEqual(["9972", "9971", "9973"].map(team => ranks.place(team, ASKED.rank)), ["1st of 3", "2nd of 3", "3rd of 3"]);
  const many = from(...Array.from({ length: 23 }, (_, n) => cycles(String(9971 + n), 50 - n, 50 - n, 50 - n)).flat());
  const said = [11, 12, 13, 21, 22, 23].map(n => many.place(String(9970 + n), ASKED.cycles).split(" ")[0]);
  assert.deepEqual(said, ["11th", "12th", "13th", "21st", "22nd", "23rd"]);
});

test("teams stand by their number, with those that are not at the event, and 9980B behind 9980", () => {
  const all = from(...["10234", "9980B", "254", "9980", "9971"].map(team => row("qm1", team, { cycles: 1 })));
  assert.deepEqual(all.teams.map(team => team.number), ["254", "9971", "9974", "9980", "9980B", "10234"]);
  assert.deepEqual(all.ranked(ASKED.cycles).map(team => team.number), ["254", "9971", "9980", "9980B", "10234"], "also when all are equal");
});

test("whoever was ranked or plays in the schedule is in every list, also when nobody has typed a list of teams", () => {
  const matches: Match[] = [{ key: "qm2", time: null, red: ["9971", "9972", "9973"], blue: ["9974", "9975", "9976"] }];
  const ranked = rank("qm1", { red: { 9972: 1, "9980B": 3 }, blue: { 9975: 2 } });
  const all = resultsFrom([ranked], Object.values(ASKED), { ...EVENT, teams: [], matches });
  assert.deepEqual(all.ranked(ASKED.rank).map(({ number, text }) => number + ": " + text), ["9972: 1", "9975: 2", "9980B: 3"]);
  assert.deepEqual(all.teams.map(({ number }) => number), ["9971", "9972", "9973", "9974", "9975", "9976", "9980B"]);
  assert.equal(line(all, "9971", ASKED.cycles), "Not watched yet | – | ");
});

test("a list says above its lines what holds for all teams, and in a line only what is different there", () => {
  const three = cycles("9971", 4, 7, 6), missed = row("qm6", "9971", {}, { outcome: "no_show" });
  const all = from(...three, row("qm4", "9971", { driver: 4 }), row("qm5", "9971", { driver: NA, broke: true }), missed);
  assert.equal(line(from(...three), "9971", ASKED.cycles), "3 matches | 5.7 | ", "a number that stands on all of them needs no words");
  assert.equal(line(all, "9971", ASKED.cycles), "5 matches, did not play in 1 | 5.7 | 3 matches");
  assert.equal(line(all, "9971", ASKED.driver), "5 matches, did not play in 1 | 4 | 1 of 2 matches");
  assert.equal(line(all, "9971", ASKED.broke), "5 matches, did not play in 1 | 1 of 1 | ", "it says by itself how often it was asked");
  assert.equal(line(all, "9971", ASKED.climb), "5 matches, did not play in 1 | – | Not asked");
  assert.equal(line(all, "9971", ASKED.height), "5 matches, did not play in 1 | – | No report yet");
  assert.equal(line(all, "9974", ASKED.cycles), "Not watched yet | – | ", "once is enough");
  assert.equal(line(from(row("qm1", "9974", {}, { outcome: "no_show" })), "9974", ASKED.cycles), "Did not play in 1 match | – | ");

  const { cycles: count, driver, broke, climb, height, rank } = ASKED;
  const above = [wordsAbove(count), wordsAbove(count, "Highest"), wordsAbove(driver, "Last 3"), wordsAbove(count, "a way of a newer app")];
  assert.deepEqual(above, ["Per match", "Highest", "Last 3, 5 is Strong", "Per match"], "early on no average stands there, but 0, 4");
  const others = [wordsAbove(broke, "Highest"), wordsAbove(climb), wordsAbove(height, "Highest"), wordsAbove(rank)];
  assert.deepEqual(others, ["", "", "Pit", "Per match, 1 is best"], "only numbers from matches are counted");
  assert.equal(wordsAbove({ ...ASKED.cycles, until: 3 }), "Per match, no longer asked");
  assert.deepEqual([scaleOf(ASKED.cycles), scaleOf(ASKED.driver), scaleOf(ASKED.rank)], ["", "5 is Strong", "1 is best"]);
});

test("a number of few matches says so in a list too, also when nobody has filled in the match form", () => {
  const rank = row("qm1", null, { red: { 9971: { place: 1 }, 9974: { place: null, out: true } } }, { form: "ranking" });
  assert.equal(line(from(rank), "9971", ASKED.rank), "Not watched yet | 1 | 1 match");
  assert.equal(from(rank).sum("9974", ASKED.rank).from, "No answer, could not play on in 1");
});

test("a bar never has a length below nothing", () => {
  const all = from(...cycles("9971", -2, 4, -1), ...cycles("9974", -3, -3, -3));
  assert.deepEqual(all.told("9971", ASKED.cycles).map(({ share }) => share), [0, 1, 0]);
  assert.deepEqual(all.ranked(ASKED.cycles).map(({ number, share }) => [number, share]), [["9971", 1], ["9974", 0]]);
});

test("a question that is no longer asked is gone, unless somebody has answered it at this event", () => {
  const old = { ...ASKED.cycles, until: 3 };
  const all = resultsFrom(cycles("9971", 4, 5, 6), [old], EVENT);
  assert.equal(all.sum("9971", old).from, "Average of only 3 matches, no longer asked", "there will never be more");
  const other = resultsFrom([row("qm1", "9971", { driver: 3 })], [old, ASKED.driver], EVENT);
  assert.deepEqual([other.question("cycles"), other.questions.map(q => q.id)], [undefined, ["driver"]]);
});

test("comments of a team begin with the last match, those of all with what was saved last, and texts from the pits are no comments", () => {
  const corrected = { number: 1000 }; // an admin has changed a count in it, so the server has given it the next number
  const all = from(
    row("qm3", "9971", { words: "third" }, corrected), row("qm1", "9971", { words: "first" }), row("qm2", "9974", { words: "other" }),
    row("qm4", "9971", { words: "" }), row(null, "9971", { drive: "Swerve" }),
  );
  assert.deepEqual(all.comments("9971").map(({ text, match, question }) => [text, match, question]), [["third", "qm3", ""], ["first", "qm1", ""]]);
  assert.deepEqual(all.comments(null).map(({ text }) => text), ["other", "first", "third"]);
  assert.equal(all.sum("9971", ASKED.drive).text, "Swerve");
  const more = question("fouls", "text", { label: "Fouls" }), two = resultsFrom([row("qm1", "9971", { words: "Fast", fouls: "Two" })], [ASKED.words, more], EVENT);
  assert.deepEqual(two.comments("9971").map(({ question, text }) => question + ": " + text), ["words: Fast", "Fouls: Two"]);
});

test("whatever has no tile of its own on a screen stands in the tile for everything else", () => {
  const tile = (type: string, set: object) => ({ id: "t_" + type, type, label: "", width: "full", set }) as PageDoc["items"][number];
  const screen = (...items: PageDoc["items"]): PageDoc => ({ kind: "page", title: "Team", about: "team", items }), all = Object.values(ASKED);
  assert.deepEqual([...shownOn(screen(tile("stat", { question: "cycles" }), tile("trend", { question: "blue" }), tile("rest", {})), all)], ["cycles", "red"]);
  assert.deepEqual([...shownOn(screen(tile("comments", {}), tile("gallery", {})), all)], ["words", "front"], "without a question these two show all of their kind, but no text from the pits");
});

test("questions come in the order of the forms as they are now, then those no longer asked, and red and blue are one", () => {
  const design = (id: string, kind: "form" | "look", asked: Asked[], now: string[]) => ({
    id, slug: id, kind, position: 1, asked, live: { doc: { title: id, about: "robot", pages: [{ items: now.map(one => ({ id: one, type: "counter" })) }] } },
  }) as unknown as Design;
  const [red, blue] = ["red", "blue"].map(side => question(side, "ranking", { label: side + " alliance", fixed: { side } }));
  const all = questionsIn([
    design("match", "form", [ASKED.cycles, ASKED.driver, ASKED.broke], ["broke", "cycles"]), design("look", "look", [], []),
    design("ranking", "form", [red!, blue!], ["red", "blue"]),
  ]);
  assert.deepEqual(all.map(({ id, form, label, ids }) => [id, form, label, ids.join()]), [
    ["broke", "match", "broke", "broke"], ["cycles", "match", "cycles", "cycles"], ["driver", "match", "driver", "driver"], ["red", "ranking", "ranking", "red,blue"],
  ]);
});
