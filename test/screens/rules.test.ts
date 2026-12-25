// The rules behind the screens that need no browser: what people type for a match, and what Save asks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asSaved, askFirst, isUntouched, playedAfterAll, withReply } from "../../src/app/fill/askFirst.ts";
import { matchKey } from "../../src/app/common/typed.ts";
import { startAnswers } from "../../src/shared/form.ts";
import { matchName } from "../../src/shared/schedule.ts";
import type { Answers, FormDoc, Report } from "../../src/shared/types.ts";

/* ---------- matches ---------- */

test("a match is understood however people write it", () => {
  const typed = {
    qm14: ["14", "q14", "Q 14", "QM14", "Qual 14", "match 14"], p3: ["P3", "practice 3"], ef1m1: ["E1", "ef1"], qf2m1: ["QF2", "quarterfinal 2"],
    sf3m1: ["SF3", "sf 3", "Semifinal 3", "sf3m1", "SF3-1"], sf3m2: ["SF3-2", "sf3m2"], f1m2: ["F2", "final 2", "f1m2"],
  };
  for (const [key, all] of Object.entries(typed)) for (const text of all) assert.equal(matchKey(text), key, text);
});

test("what is not a match is not made into one", () => {
  const others = ["", " ", "Q", "Q0", "0", "Q14-2", "blue", "14 or 15", "Q1234", "sf", "-3", "constructor3", "9980B"];
  for (const text of others) assert.equal(matchKey(text), null, text);
});

test("every name the app writes for a match can be typed again", () => {
  for (const key of ["p1", "qm1", "qm99", "ef2m1", "qf4m2", "sf13m1", "sf13m2", "f1m1", "f1m3"])
    for (const short of [true, false]) assert.equal(matchKey(matchName(key, short)), key, matchName(key, short));
});

/* ---------- what Save asks ---------- */

const item = (id: string, type: string, set = {}, required = false) => ({ id, type, label: id, width: "full" as const, set, required });
const doc = (about: FormDoc["about"], ...items: ReturnType<typeof item>[]): FormDoc =>
  ({ kind: "form", title: "Test", about, pages: [{ id: "p", title: "P", big: true, items }] });
const report = (form: FormDoc, answers: Answers = {}, untapped?: string[]): Report => {
  const start = startAnswers(form), fresh = Object.keys(start).filter(id => start[id] === 0 || start[id] === false);
  return {
    id: "r", form: "f", version: "v", revision: 1, event: "e", match: "qm1", team: "9971", seat: "red1", scout: "Avery", outcome: "played",
    answers: { ...start, ...answers }, untapped: untapped ?? fresh.filter(id => !(id in answers)), startedAt: "", savedAt: "",
  };
};
const fouls = item("Fouls", "counter", { untapped: "No answer" });
const match = doc("robot", item("Cycles", "counter"), fouls, item("Broke", "yesno"), item("Notes", "text"));
const titleOf = (form: FormDoc, one: Report) => askFirst(form, one)?.title ?? null;

test("Save asks about a robot as long as nothing in the form says that it played", () => {
  const nothing = "Nothing was counted. What happened?", driver = item("Driver", "rating", { extra: "Can’t tell" });
  const form = doc("robot", ...match.pages[0]!.items as never[], driver);
  assert.equal(titleOf(form, report(form)), nothing);
  assert.equal(titleOf(form, report(form, { Notes: "Never left the pit" })), nothing, "a comment is no count");
  assert.equal(titleOf(form, report(form, { Cycles: 0, Broke: false })), nothing, "tapped by mistake and taken back");
  assert.equal(titleOf(form, report(form, { Driver: "na", Notes: "Was not there" })), nothing, "nobody can rate a robot that is not there");
  const saysPlayed: Answers[] = [{ Cycles: 1 }, { Broke: true }, { Driver: 3 }, { Fouls: 0 }];
  for (const answers of saysPlayed) assert.equal(titleOf(form, report(form, answers)), null, JSON.stringify(answers));
});

test("a form without counts asks whether it is really empty, and only a robot can fail to play", () => {
  const driver = doc("robot", item("Driver", "rating")), pit = doc("team", item("Height", "number"), item("Notes", "text"));
  const words = (form: FormDoc) => askFirst(form, report(form))!.replies.map(r => r.words);
  assert.deepEqual([titleOf(driver, report(driver)), words(driver)], ["This form is still empty.", ["Save it empty", "It did not play"]]);
  assert.deepEqual(words(pit), ["Save it empty"]);
  assert.equal(titleOf(pit, report(pit, { Notes: "Friendly" })), null);
});

test("there is one question at most: an untouched form is not asked about its required questions as well", () => {
  const form = doc("robot", item("Cycles", "counter"), item("Driver", "rating", {}, true), item("Defense", "rating", {}, true));
  assert.equal(titleOf(form, report(form)), "Nothing was counted. What happened?");
  assert.equal(titleOf(form, report(form, { Cycles: 2 })), "2 answers are missing: Driver, Defense.");
  assert.equal(titleOf(form, report(form, { Cycles: 2, Driver: 3 })), "Defense has no answer yet.");
  assert.equal(titleOf(form, report(form, { Cycles: 2, Driver: "na", Defense: 1 })), null, "the extra button is an answer");
});

test("It scored nothing makes every count a real zero and leaves the rest as it was", () => {
  const after = withReply(match, report(match, { Notes: "Slow" }), "scored nothing");
  assert.deepEqual(after.answers, { Cycles: 0, Fouls: 0, Broke: false, Notes: "Slow" });
  assert.deepEqual([after.outcome, after.untapped], ["played", ["Broke"]]);
});

test("It did not play saves only what was written, asks nothing more, and can be taken back", () => {
  const away = asSaved(match, withReply(match, report(match, { Notes: "Never came" }), "did not play"));
  assert.deepEqual([away.outcome, away.answers, away.untapped], ["no_show", { Notes: "Never came" }, []]);
  assert.equal(askFirst(match, away), null);
  const back = playedAfterAll(match, away);
  assert.deepEqual([back.outcome, back.untapped], ["played", ["Cycles", "Broke"]]);
  assert.deepEqual(back.answers, { Cycles: 0, Fouls: null, Broke: false, Notes: "Never came" });
});

test("until it is saved, It did not play takes nothing away", () => {
  const counted = report(match, { Cycles: 4 }), away = withReply(match, counted, "did not play");
  assert.deepEqual(playedAfterAll(match, away), counted);
  assert.deepEqual(asSaved(match, counted), counted, "a robot that played is saved as it is");
  assert.deepEqual(asSaved(match, { ...counted, takenBack: true }), counted, "and one that was taken back counts again");
});

test("a form counts as untouched only while every answer is as it was at the start", () => {
  assert.ok(isUntouched(match, report(match)));
  assert.ok(isUntouched(match, report(match, { Cycles: 0 })), "tapped and taken back");
  assert.ok(!isUntouched(match, report(match, { Notes: "x" })));
  assert.ok(!isUntouched(match, withReply(match, report(match), "did not play")));
});
