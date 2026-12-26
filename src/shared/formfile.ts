// A form as a file: written when somebody saves one under History, read when somebody opens one in the editor or publishes it in the terminal.
// Result screens and the look are the same kind of file.
import type { DesignFile, HandBack } from "./api.ts";
import type { Doc } from "./types.ts";

export interface FormFile {
  slug: string | null; // null in a file that holds nothing but the form
  base: string | null; // the version it was made from, so that nobody overwrites what was published meanwhile
  doc: Doc;
}

/** Easy to read and to change in any editor. */
export const fileText = ({ slug, base, doc }: Pick<DesignFile, "slug" | "base" | "doc">): string =>
  JSON.stringify({ slug, base, doc }, null, 2) + "\n";

/**
 * Takes the files of the editor, those of the command line, which hold only the form, and a version that a phone has handed back, as Setup
 * gives it out under Safety. Whether the form is good is for the server to say.
 */
export function readFormFile(bytes: Uint8Array): FormFile {
  const twoBytes = bytes[0] === 0xff && bytes[1] === 0xfe; // for each letter, as Windows PowerShell writes
  let content: unknown;
  try {
    content = JSON.parse(new TextDecoder(twoBytes ? "utf-16le" : "utf-8").decode(bytes));
  } catch (e) {
    throw new Error("This file is damaged or is not a form. " + (e as Error).message, { cause: e });
  }
  const { slug, base, doc, version } = (content ?? {}) as Partial<FormFile & HandBack>;
  if (doc === undefined) return { slug: null, base: null, doc: version?.doc ?? (content as Doc) };
  return { slug: typeof slug === "string" ? slug : null, base: typeof base === "string" ? base : null, doc };
}
