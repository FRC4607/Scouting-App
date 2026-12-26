// On GitHub every failed test stands on the page of the run, with its line and the reason. The log there has thousands of lines,
// and only people who have signed in can read it.
import { relative } from "node:path";
import type { run } from "node:test";

const MOST = 10; // GitHub shows no more than these of one step
const LONGEST = 4_000;

export function tellGitHub(results: ReturnType<typeof run>): void {
  const others: string[] = [];
  let told = 0;
  results.on("test:fail", ({ name, file, line, details }) => {
    const error = details.error as Error & { failureType?: string };
    if (error.failureType === "subtestsFailed") return; // the test inside is told by itself
    if (++told < MOST) say({ file: file && relative(process.cwd(), file), line, title: name }, reason(error));
    else others.push(name);
  });
  results.on("end", () => {
    if (others.length) say({ title: `${others.length} more failed` }, others.join("\n"));
  });
}

const reason = ({ cause, message }: Error): string =>
  (cause instanceof Error ? cause.stack ?? cause.message : String(cause ?? message)).replace(/\n +at .*node:internal.*/g, "").slice(0, LONGEST);

/** A line that GitHub takes out of the log and puts on the page. */
function say(where: Record<string, string | number | undefined>, text: string): void {
  const marks = Object.entries(where).filter(([, value]) => value !== undefined).map(([key, value]) => `${key}=${escaped(String(value), /[%\r\n:,]/g)}`);
  process.stdout.write(`\n::error ${marks.join(",")}::${escaped(text, /[%\r\n]/g)}\n`);
}

const escaped = (text: string, what: RegExp): string => text.replace(what, sign => "%" + sign.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
