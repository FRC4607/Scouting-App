// Forms as files: what somebody saves can be opened again, here or on another server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileText, readFormFile } from "../../src/shared/formfile.ts";
import type { FormDoc } from "../../src/shared/types.ts";
import pit from "../../src/server/start/pit.json" with { type: "json" };

const MARK = String.fromCharCode(0xfeff); // some programs on Windows write it in front of a text
const bytes = (text: string) => new TextEncoder().encode(text);
const doc = pit as FormDoc;

test("a downloaded form comes back as it was, with the version it was made from", () => {
  const text = fileText({ slug: "pit", base: "v_1", doc });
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
