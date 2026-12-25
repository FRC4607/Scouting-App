// Made-up reports have to pass for real ones, or the editor would show something that cannot happen.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Design } from "../../src/shared/api.ts";
import { checkAnswers, questionsOf } from "../../src/shared/form.ts";
import { madeUpRows } from "../../src/shared/madeup.ts";
import { forms, type FormName } from "../help/samples.ts";

const names: FormName[] = ["match", "pit", "ranking", "every"];
const designs = names.map(id => ({ id, slug: id, kind: "form", live: { doc: forms[id].doc } }) as unknown as Design);

test("every made-up answer fits its question, and every question but photos has some", () => {
  const rows = madeUpRows(designs, null), of = (form: FormName) => rows.filter(row => row.form === form);
  for (const form of names) for (const row of of(form)) assert.deepEqual(checkAnswers(forms[form].doc, row.answers), {}, form);
  assert.deepEqual(names.map(form => of(form).length), [48, 6, 8, 48], "a robot in a match, a team in the pits, a whole match");
  for (const form of names) for (const { id, type, label } of questionsOf(forms[form].doc))
    assert.ok(type === "photo" || of(form).some(row => row.answers[id] !== null), form + ": " + label);
});
