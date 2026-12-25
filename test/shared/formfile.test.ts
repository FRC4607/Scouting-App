// Forms as files: what is downloaded can be published again, and questions that mean something else get new ids.
import assert from "node:assert/strict";
import { test } from "node:test";
import { itemsOf } from "../../src/shared/form.ts";
import { fileText, readFormFile, withNewIds } from "../../src/shared/formfile.ts";
import type { FormDoc, Item } from "../../src/shared/types.ts";
import pit from "../../src/server/start/pit.json" with { type: "json" };

const MARK = String.fromCharCode(0xfeff); // some programs on Windows write it in front of a text
const bytes = (text: string) => new TextEncoder().encode(text);
const doc = pit as FormDoc, itemCalled = (form: FormDoc, label: string): Item => itemsOf(form).find(item => item.label === label)!;

test("a downloaded form comes back as it was, with the version it was made from", () => {
  const text = fileText({ slug: "pit", base: "v_1", doc, versions: [] });
  assert.deepEqual(readFormFile(bytes(text)), { slug: "pit", base: "v_1", doc });
  assert.ok(text.split("\n").length > 100, "people read it in an editor");
});

test("the files of the command line work too, also when a Windows program wrote them", () => {
  assert.deepEqual(readFormFile(bytes(JSON.stringify(doc))), { slug: null, base: null, doc });
  const wide = new Uint8Array(Buffer.from(MARK + JSON.stringify(doc), "utf16le"));
  assert.deepEqual(readFormFile(wide).doc, doc);
  assert.deepEqual(readFormFile(bytes(MARK + JSON.stringify(doc))).doc, doc);
});

test("a file that is no JSON is refused with a sentence, and anything else is left for the server to judge", () => {
  assert.throws(() => readFormFile(bytes("{ broken")), /^Error: This file is damaged or is not a form\./);
  assert.throws(() => readFormFile(bytes("")), /is damaged or is not a form/);
  for (const content of ["null", "5", '"text"', "[]", "{}"]) assert.deepEqual(readFormFile(bytes(content)).slug, null, content);
});

test("something that means something else now gets a new id and a new column, and all other ids stay", () => {
  const language = itemCalled(doc, "Programming language"), height = itemCalled(doc, "Robot height"), java = language.options![0]!;
  const next = withNewIds(doc, new Map([[height.id, "q_new000000001"], [language.id + "/" + java.id, "o_new000000001"]])) as FormDoc;
  const { column, ...fresh } = height;
  assert.equal(column, "height");
  assert.deepEqual(itemCalled(next, "Robot height"), { ...fresh, id: "q_new000000001" });
  assert.deepEqual(itemCalled(next, "Programming language"), {
    ...language, options: [{ id: "o_new000000001", label: "Java" }, ...language.options!.slice(1)],
  });
  const others = (form: FormDoc) => itemsOf(form).filter(item => !["Robot height", "Programming language"].includes(item.label));
  assert.deepEqual(others(next), others(doc));
  assert.equal(itemCalled(doc, "Robot height").id, height.id, "the document of the file is not touched");
});
