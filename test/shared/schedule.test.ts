// The days of an event, the same for phones, for the Setup screen and for the server. Which match is on the field, and which one a phone offers next.
import assert from "node:assert/strict";
import { test } from "node:test";
import { byPlay, isOn, isOver, nextMatch, playedNow } from "../../src/shared/schedule.ts";
import type { Match } from "../../src/shared/types.ts";

test("an event is over only when its last day has ended everywhere on earth", () => {
  const over = (ends: string, now: string) => isOver({ ends }, Date.parse(now));
  assert.ok(!over("2027-02-20", "2027-02-20T23:59:59Z"));
  assert.ok(!over("2027-02-20", "2027-02-21T11:00:00Z"), "still Saturday evening in Hawaii");
  assert.ok(over("2027-02-20", "2027-02-22T00:00:00Z"));
  assert.ok(!over("", "2027-02-22T00:00:00Z"), "an event without an end is never over");
});

test("an event goes on from the day before to the day after", () => {
  const days = { starts: "2027-03-12", ends: "2027-03-14" };
  for (const [now, goesOn] of [
    ["2027-03-10T23:00Z", false], ["2027-03-11T06:00Z", true], ["2027-03-15T04:00Z", true], ["2027-03-16T01:00Z", false],
  ] as const) assert.equal(isOn(days, Date.parse(now)), goesOn, now);
});

/* ---------- the order of the matches ---------- */

test("in a best of three all pairs play their first game before anybody plays a second one", () => {
  const inOrder = (...keys: (string | null)[]) => assert.deepEqual(keys.toReversed().sort(byPlay), keys);
  inOrder("sf1m1", "sf2m1", "sf1m2", "sf2m2", "sf1m3", "sf2m3");
  inOrder(null, "p2", "qm1", "qm2", "qm10", "ef1m1", "qf1m1", "qf4m1", "qf1m2");
  inOrder("sf1m1", "sf2m1", "sf13m1", "f1m1", "f1m2", "f1m3"); // the official playoffs with double elimination
});

/* ---------- the match on the field ---------- */

test("a match is being played from two minutes before its time until eight minutes after it", () => {
  const time = clock("10:00"), match = (key: string, time: number | null) => ({ key, time, red: [], blue: [] });
  const matches = [match("qm1", time), match("qm2", time + 600), match("qm3", null)];
  const at = (minutes: number) => playedNow(matches, (time + minutes * 60) * 1000)?.key;
  assert.deepEqual([-3, -1, 0, 7, 8.1, 9, 17, 19].map(at), [undefined, "qm1", "qm1", "qm1", "qm2", "qm2", "qm2", undefined]);
  assert.equal(playedNow([{ ...matches[0]!, score: { red: 1, blue: 2 } }], time * 1000), undefined, "with a score it is over");
});

/* ---------- the next match ---------- */

/** "11:40" on the first day of the event, "Sat 9:00" on the second, in seconds. */
function clock(text: string): number {
  const [time, day] = text.split(" ").reverse() as [string, string?], [hour, minute] = time.split(":").map(Number) as [number, number];
  return Date.UTC(2027, 2, day === "Sat" ? 13 : 12, hour, minute) / 1000;
}
const match = (key: string, time: string | null): Match => ({ key, time: time && clock(time), red: [], blue: [] } as Match);
const plan = [
  match("qm16", "11:30"), match("qm17", "11:40"), match("qm18", "11:50"), match("qm19", "13:00"), match("qm20", "13:10"), match("qm21", "13:20"),
  match("qm22", "Sat 9:00"), match("qm23", "Sat 9:10"),
];
const offered = (last: string | null, lastAt: string, now: string, matches = plan) => {
  const { match, likely } = nextMatch(matches, last, clock(lastAt), clock(now));
  return match?.key ?? likely.map(m => m.key).join(" ");
};

test("from match to match the next one is offered, also when the event runs late", () => {
  assert.equal(offered("qm17", "11:40", "11:45"), "qm18");
  assert.equal(offered("qm17", "12:30", "12:40"), "qm18", "fifty minutes late, but this scout has just been at work");
  assert.equal(offered("qm18", "11:50", "12:50"), "qm19", "after lunch, when nothing was missed");
  assert.equal(offered("qm21", "13:20", "Sat 8:55"), "qm22", "on the second morning");
  assert.equal(offered("qm23", "Sat 9:10", "Sat 9:12"), "", "that was the last one");
});

test("after a break the match that was missed is not offered alone, because the clock says that others are nearer", () => {
  assert.equal(offered("qm17", "11:40", "12:58"), "qm18 qm19 qm20 qm21");
  assert.equal(offered("qm19", "13:00", "Sat 8:55"), "qm20 qm21 qm22 qm23", "the afternoon was missed");
  assert.equal(offered("qm16", "11:30", "Sat 8:55"), "qm17 qm21 qm22 qm23", "and the one after the last stays first in the list");
  const untimed = plan.map(m => ({ ...m, time: null }));
  assert.equal(offered("qm17", "11:40", "12:58", untimed), "qm18", "without times nobody knows better");
});

test("a phone that has saved nothing yet begins with the first match, or with a few when the event is going on", () => {
  assert.equal(offered(null, "0:00", "11:20"), "qm16");
  assert.equal(offered(null, "0:00", "13:05"), "qm18 qm19 qm20 qm21");
  assert.equal(offered(null, "0:00", "13:05", []), "");
});
