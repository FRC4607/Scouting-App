// Corrections are laid over a report in the same way on the server and on the screen of the admin who makes them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { withFixes } from "../../src/shared/fixes.ts";
import type { Answer, Fix, FixField, Report } from "../../src/shared/types.ts";

const report: Report = {
  id: "r_1", form: "d_match", version: "v_1", revision: 1, event: "2027test", match: "qm1", team: "9971", seat: "red1", scout: "Avery", outcome: "played",
  answers: { q_auto: 0, q_broke: false, q_words: "Fast" }, untapped: ["q_auto", "q_broke"], startedAt: "", savedAt: "",
};
const fix = (field: FixField, value: Answer, was: Answer, more: Partial<Fix> = {}): Fix => ({ id: "f_" + field, report: report.id, field, value, was, reason: "", by: "Sam", at: "", ...more });
const asked = (now: Partial<Report>, ...fixes: Fix[]) => withFixes({ ...report, ...now }, fixes).asks.map(({ field }) => field);

test("an answer that somebody has corrected is no longer one that nobody has tapped", () => {
  const { report: now } = withFixes(report, [fix("answers.q_auto", 0, 0)]);
  assert.deepEqual([now.untapped, report.untapped], [["q_broke"], ["q_auto", "q_broke"]], "also when the correction says that the 0 is right, and the report itself stays as it is");
});

test("a scout who says the same as the correction has not contradicted it, and one who says something else has", () => {
  const team = fix("team", "9972", "9971"), auto = fix("answers.q_auto", 3, 0);
  assert.deepEqual(asked({}, team, auto), [], "the scout has changed nothing");
  assert.deepEqual(asked({ team: "9972", answers: { ...report.answers, q_auto: 3 } }, team, auto), []);
  assert.deepEqual(asked({ team: "9973", answers: { ...report.answers, q_auto: 4 } }, team, auto), ["team", "answers.q_auto"]);
  assert.deepEqual(asked({ team: "9973" }, { ...team, undone: true }), [], "what was taken back asks for nothing");
});

test("a correction that empties an answer leaves it empty, and never as if nobody had been asked", () => {
  for (const nothing of ["", null, [], {}] as Answer[]) assert.deepEqual(withFixes(report, [fix("answers.q_words", nothing, "Fast")]).report.answers, { ...report.answers, q_words: null });
});
