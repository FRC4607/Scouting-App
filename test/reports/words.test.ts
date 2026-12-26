// The list of reports and the history of one of them in words, without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import { isMeant, marksOf, needsLook, type NamedLine } from "../../src/app/reports/lines.ts";
import { wordsFor } from "../../src/app/reports/words.ts";
import type { ReportFile } from "../../src/shared/api.ts";
import { startAnswers } from "../../src/shared/form.ts";
import type { Answer, Fix, FixField, FormDoc, Report, Version } from "../../src/shared/types.ts";
import { forms } from "../help/samples.ts";

/* ---------- the list ---------- */

const line = (id: string, more: Partial<NamedLine> = {}): NamedLine => ({
  id, form: "match", title: "Match", match: "qm14", team: "9974", name: "Prairie Bots", seat: "red2", scout: "Avery", outcome: "played", savedAt: "",
  savedIn: "2027demo", counted: true, takenBack: false, fixes: 0, unfit: 0, asks: 0, ...more,
});
const marks = (more: Partial<NamedLine>, ...others: NamedLine[]) => marksOf(line("a", more), [line("a", more), ...others]);

test("what is special about a report stands in its line, what needs a decision first", () => {
  assert.equal(marks({}), "");
  assert.equal(marks({ fixes: 2 }), "2 corrections");
  assert.equal(marks({ unfit: 1, outcome: "no_show" }), "1 answer does not fit, did not play", "one sentence, so only its first word has a capital letter");
  assert.equal(marks({ asks: 1 }, line("b", { scout: "Mia" })), "Avery has changed what was corrected, also reported by Mia");
  assert.equal(marks({ asks: 1, fixes: 1, unfit: 2 }), "Avery has changed what was corrected, 2 answers do not fit, 1 correction");
});

test("a report that does not count says who has decided it, and that decision is not one more correction", () => {
  assert.equal(marks({ counted: false, fixes: 1 }), "Left out");
  assert.equal(marks({ counted: false, fixes: 3 }), "Left out, 2 corrections");
  assert.equal(marks({ counted: false, takenBack: true }), "Taken back by Avery");
  assert.equal(marks({ counted: true, takenBack: true, fixes: 1 }), "Taken back by Avery, but it counts");
});

test("two reports about one robot in one match are named on both, also when a number or a seat is wrong in one of them", () => {
  const mia = (more: Partial<NamedLine>) => line("b", { scout: "Mia", ...more });
  assert.equal(marks({}, mia({})), "Also reported by Mia");
  assert.equal(marks({}, mia({ team: "9947" })), "Also reported by Mia", "the same seat");
  assert.equal(marks({}, mia({ seat: "blue1" })), "Also reported by Mia", "the same number");
  assert.equal(marks({}, mia({}), line("c", { scout: "Theo" }), line("d", { scout: "Theo" })), "Also reported by Mia and Theo");
  const others = [mia({ match: "qm15" }), mia({ counted: false }), mia({ form: "other" }), mia({ team: "9971", seat: "red1" })];
  for (const other of others) assert.equal(marks({}, other), "", JSON.stringify(other));
  assert.equal(marks({ counted: false, fixes: 1 }, mia({})), "Left out", "then there is only one that counts");
  assert.equal(marks({ match: null, seat: null }, mia({ match: null, seat: null })), "", "in the pits people may look twice");
  assert.equal(marks({ team: null, seat: null }, mia({ team: null, seat: null })), "", "and two rankings of one match are fine, too");
});

test("only what counts needs a look", () => {
  const all = [line("a"), line("b", { unfit: 1 }), line("c", { asks: 1 }), line("d", { unfit: 1, asks: 1, counted: false }), line("e", { fixes: 4 })];
  assert.deepEqual(all.filter(needsLook).map(({ id }) => id), ["b", "c"]);
});

test("a report is found by its team, its scout or its match, written in any way, and by several of them", () => {
  const found = (typed: string, more: Partial<NamedLine> = {}) => isMeant(line("a", more), typed);
  for (const typed of ["", " ", "9974", "99", "prairie", "avery", "AVE", "q14", "Q 14", "14", "match 14", "qual 14", "q", "qm14", "Match", "q14 9974", "Avery 14", "99 74", "red", "Q14 Red 2"])
    assert.ok(found(typed), typed);
  for (const typed of ["9971", "974", "Q1", "1", "Q15", "Mia", "pit", "q14 9971", "SF3", "blue 2", "red 1", "2"]) assert.ok(!found(typed), typed);
  for (const typed of ["SF3", "sf 3", "semifinal 3", "semi"]) assert.ok(found(typed, { match: "sf3m1" }), typed);
  assert.ok(!found("q14", { match: null }) && found("pit 9974", { match: null, title: "Pit" }));
  assert.ok(found("9980b", { team: "9980B" }) && !found("9980b", { team: "9980" }));
});

/* ---------- one report ---------- */

const doc: FormDoc = forms.every.doc, version: Version<FormDoc> = { id: "v", design: "f", number: 1, doc, hash: "", needs: [], note: "", by: "", at: "" };
const report = (answers: Record<string, Answer>, more: Partial<Report> = {}): Report => ({
  id: "r", form: "f", version: "v", revision: 1, event: "practice", match: "qm1", team: "9917", seat: "red1", scout: "Avery", outcome: "played",
  answers: { ...startAnswers(doc), ...answers }, untapped: [], startedAt: "", savedAt: "2027-03-13T15:00:00.000Z", ...more,
});
const wordsOf = (sent: Report, more: Partial<ReportFile> = {}) => wordsFor(
  { version, sent, now: sent, savedAt: sent.savedAt, counted: true, problems: {}, asks: [], fixes: [], earlier: [], ...more },
  [{ key: "practice", name: "Practice" }, { key: "2027demo", name: "Demo event" }].map(event => ({ ...event, starts: "", ends: "", practice: false })),
);
const answer = (id: string) => ("answers.q_" + id) as FixField;
const { show, nameOf } = wordsOf(report({})), shows = (id: string, value: Answer, most?: number) => show(answer(id), value, most);

test("every kind of answer has words, and what does not fit is shown as it came", () => {
  assert.deepEqual([shows("counter_small_count", 0), shows("yesno_small_yes_or_no", false), shows("number_number", 28.5)], ["0", "No", "28.5 in"]);
  assert.deepEqual([shows("rating_rating", 4), shows("rating_rating", "na"), shows("choice_one", "na")], ["4", "Can’t tell", "Not sure"]);
  assert.deepEqual([shows("choice_one", "o_left"), shows("choice_several", ["o_up", "o_down"])], ["Left", "Up; Down"]);
  assert.equal(shows("ranking_ranking", { 9972: { place: 2, out: true }, 9971: { place: 1 } }), "1: 9971; 2: 9972 (out)");
  assert.equal(shows("photo_photo", ["11111111-1111-4111-8111-111111111111"]), "1 photo");
  assert.deepEqual([null, "", []].map(value => shows("text_text", value)), ["nothing", "nothing", "nothing"]);

  assert.deepEqual([shows("number_number", "About 20"), shows("counter_small_count", 2.5)], ["“About 20”", "2.5"]);
  assert.deepEqual([shows("choice_one", "o_gone"), shows("choice_one", 7), shows("yesno_small_yes_or_no", "maybe")], ["Unknown option", "Unknown option", "“maybe”"]);
  assert.deepEqual([shows("photo_photo", "x"), shows("ranking_ranking", { 9971: null } as never)], ["“x”", '{"9971":null}']);
  assert.deepEqual([shows("gone", 7), nameOf(answer("gone"))], ["7", "a question that this form does not have"]);
});

test("a long text is cut where a sentence needs it, and never in the middle of an emoji", () => {
  assert.equal(shows("text_text", "Fast and clean", 8), "“Fast and…”");
  assert.equal(shows("text_text", "🤖🤖🤖", 2), "“🤖🤖…”");
  assert.equal(shows("text_text", "x".repeat(4000)).length, 123);
});

test("below a correction stands what the scout has said, a comment as a whole", () => {
  const { said } = wordsOf(report({ q_counter_small_count: 7, q_photo_photo: ["11111111-1111-4111-8111-111111111111"], q_text_comments: "x" }));
  assert.equal(said(answer("counter_small_count")), "Avery said 7");
  assert.equal(said(answer("text_text")), "Avery left it empty");
  assert.equal(said(answer("photo_photo")), "Avery took 1 photo");
  assert.deepEqual((["match", "seat", "team"] as const).map(said), ["Avery said Q1", "Avery said Red 1", "Avery said 9917"]);
  assert.deepEqual([said("event"), said("outcome")], ["Avery saved it in Practice", "Avery said that it played"]);
  assert.equal(wordsOf(report({ q_text_text: "x".repeat(4000) })).said(answer("text_text")).length, 4013);
});

test("the history tells who has changed what, from what to what, the latest first", () => {
  const count = "q_counter_small_count", field = answer("counter_small_count");
  const fix = (minute: number, what: FixField, value: Answer, was: Answer, more: Partial<Fix> = {}): Fix =>
    ({ id: "x" + minute, report: "r", field: what, value, was, reason: "", by: "Sam", at: "2027-03-13T15:" + minute + ":00.000Z", undone: false, ...more });
  const saved = (minute: number, answers: Record<string, Answer>, more: Partial<Report> = {}) => report(answers, { savedAt: "2027-03-13T15:" + minute + ":00.000Z", ...more });
  const { history } = wordsOf(saved(50, { [count]: 9 }, { scout: "Eli", takenBack: true }), {
    earlier: [saved(10, { [count]: 7 }), saved(30, { [count]: 9 }), saved(40, { [count]: 9 }, { scout: "Eli" })],
    fixes: [
      fix(20, field, 8, 7), fix(21, "team", "9971", "9917", { undone: true }), fix(22, "event", "2027demo", "practice"), fix(23, "outcome", "no_show", "played"),
      fix(55, "counted", true, false, { by: "Priya" }), fix(56, "counted", false, false, { by: "Priya" }),
    ],
  });
  assert.deepEqual(history().map(({ who, did, isUndone }) => who + " " + did + (isUndone ? ", put back" : "")), [
    "Priya left this report out", "Priya counted this report again", "Eli took this report back", "Eli is the scout now, before it was Avery",
    "Avery changed Small count from 7 to 9", "Sam said that it did not play", "Sam changed the event from Practice to Demo event",
    "Sam changed the team from 9917 to 9971, put back", "Sam changed Small count from 7 to 8", "Avery saved this report",
  ]);
});
