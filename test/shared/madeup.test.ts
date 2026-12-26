// Made-up reports have to pass for real ones, or the editor would show something that cannot happen.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Design } from "../../src/shared/api.ts";
import { checkAnswers, questionsOf } from "../../src/shared/form.ts";
import { madeUpAnswers, madeUpRows, PLAN } from "../../src/shared/madeup.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import { defineWidget, type Widget } from "../../src/widgets/widget.ts";
import { forms, question, type FormName } from "../help/samples.ts";

const names: FormName[] = ["match", "pit", "ranking", "every"];
const designs = names.map(id => ({ id, slug: id, kind: "form", live: { doc: forms[id].doc } }) as unknown as Design);

test("every made-up answer fits its question, and every question but photos has some", () => {
  const rows = madeUpRows(designs, null), of = (form: FormName) => rows.filter(row => row.form === form);
  for (const form of names) for (const row of of(form)) assert.deepEqual(checkAnswers(forms[form].doc, row.answers), {}, form);
  assert.deepEqual(names.map(form => of(form).length), [48, 6, 8, 48], "a robot in a match, a team in the pits, a whole match");
  for (const form of names) for (const { id, type, label } of questionsOf(forms[form].doc))
    assert.ok(type === "photo" || of(form).some(row => row.answers[id] !== null), form + ": " + label);
});

test("a widget that somebody has just added has made-up answers by itself, and settings that nobody has touched have their start", () => {
  const stars = defineWidget({
    type: "made-up stars", name: "Stars", hint: "", icon: "star", kind: "number", on: ["form"], minWidth: 200,
    settings: [{ id: "most", label: "Most stars", is: "number", start: 7, effect: "fixed" }], sample: item => item.set.most,
  });
  const all = widgets as Map<string, Widget>, items = [question(stars.type, "Shooting"), question("ranking", "Red alliance")];
  all.set(stars.type, stars as unknown as Widget);
  const doc: FormDoc = { kind: "form", title: "Match", about: "match", pages: [{ id: "p_1", title: "Only", items }] };
  const [shooting, red] = Object.values(madeUpAnswers(doc, 0, PLAN));
  assert.deepEqual([shooting, Object.keys(red!)], [7, PLAN.red]);
  all.delete(stars.type);
});
