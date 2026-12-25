// Random event days with a fixed seed. After every step the phone must show what the scout did, nothing may be shown as sent
// that the server never had, and in the evening everything must have arrived exactly once.
// One day alone, with its story: DAY=17 node --test test/phone/days.test.ts. More days after a change to the sending: DAYS=1000 npm test
import assert from "node:assert/strict";
import { availableParallelism } from "node:os";
import { test } from "node:test";
import { startChrome } from "../help/browser.ts";
import { Day } from "../help/phone/day.ts";
import { stage } from "../help/phone/stage.ts";

const here = stage(5327);
const { DAY, DAYS = "150" } = process.env;
const days = DAY ? [Number(DAY)] : Array.from({ length: Number(DAYS) }, (_, i) => i + 1);

const title = days.length + " bad event days end with every report and photo on the server, and nobody was told anything wrong";
test(title, { timeout: 1_800_000 }, async t => {
  const seen: Record<string, number> = {}, bad: string[] = [];
  /** Plays one day after the other in a browser of its own. */
  const line = async () => {
    const chrome = await startChrome();
    for (let number = days.shift(); number !== undefined; number = days.shift()) {
      const day = new Day(number, here.server, chrome);
      await day.play().catch(e => bad.push("Day " + number + ": " + e.message + "\n  " + day.story.join("\n  ")));
      for (const [what, times] of Object.entries(day.seen)) seen[what] = (seen[what] ?? 0) + times;
      if (DAY) t.diagnostic(day.story.join("\n"));
    }
    await chrome.close();
  };
  await Promise.all(Array.from({ length: Math.min(8, Math.ceil(availableParallelism() / 2), days.length) }, line));
  t.diagnostic(Object.entries(seen).map(([what, times]) => what + ": " + times).join(", "));
  assert.equal(bad.length, 0, bad.length + " days went wrong. The first ones:\n" + bad.slice(0, 3).join("\n\n"));
});
