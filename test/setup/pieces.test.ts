// The parts of the Setup screen that need no browser: what is wrong, and what goes to the server after typing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { draftOf, isChanged, keyFor, newDraft, wishOf } from "../../src/app/setup/event/draft.ts";
import { playedNow, problemsOf } from "../../src/app/setup/rightNow.ts";
import { ago, clockOf, dayInWords, daysInWords, moment } from "../../src/app/setup/words.ts";
import type { Device, Status } from "../../src/shared/api.ts";
import { count, list } from "../../src/shared/text.ts";
import type { EventInfo, Match } from "../../src/shared/types.ts";

const NOW = new Date(2027, 2, 13, 10, 0).getTime(), HOUR = 3_600_000;
const before = (hours: number) => new Date(NOW - hours * HOUR).toISOString();
const event: EventInfo = {
  key: "2027test", name: "Test Regional", starts: "2027-03-12", ends: "2027-03-14", practice: false, updatedAt: null,
  teams: [{ number: "9971", name: "Gear Grinders" }, { number: "9972", name: "Iron Moose" }],
  matches: [{ key: "qm1", time: NOW / 1000 + 30, red: ["9971"], blue: ["9972"] }, { key: "qm2", time: null, red: [], blue: [] }],
};
const phone = (name: string, waiting: number): Device =>
  ({ id: name, name, admin: false, app: null, seenAt: before(1), joinedAt: before(5), waiting, unfinished: 0 });
const fine: Status = {
  teamCode: "ABCD-EFGH", event, events: [], seats: {}, devices: [phone("Mia", 0)], designs: [], aside: [], loaded: true, tba: true, links: false,
  backup: { at: before(7), copiedAt: before(7), problem: null }, tables: { problem: null },
};
const said = (change: Partial<Status>) => problemsOf({ ...fine, ...change }, NOW).map(({ part, says }) => part + ": " + says);

/* ---------- words ---------- */

test("times are told the way people tell them", () => {
  assert.deepEqual([0, 1, 59, 60, 23 * 60, 24 * 60].map(minutes => ago(new Date(NOW - minutes * 60_000).toISOString(), NOW)), [
    "just now", "1 minute ago", "59 minutes ago", "1 hour ago", "23 hours ago", "on March 12",
  ]);
  assert.equal(ago(new Date(NOW + 5000).toISOString(), NOW), "just now", "the clock of a server can be a little ahead");
  assert.deepEqual([moment(before(7), NOW), moment(before(31), NOW)], ["today at 3:00 AM", "March 12 at 3:00 AM"]);
  assert.deepEqual([dayInWords("2027-03-14", NOW), dayInWords("2026-03-14", NOW)], ["March 14", "March 14, 2026"]);
  assert.deepEqual([daysInWords(event, NOW), daysInWords({ starts: "2027-03-14", ends: "2027-03-14" }, NOW)], ["March 12 to March 14", "March 14"]);
  const clocks = [[0, 5], [12, 0], [13, 30], [23, 59]].map(([h, m]) => clockOf(new Date(2027, 2, 1, h, m)));
  assert.deepEqual(clocks, ["12:05 AM", "12:00 PM", "1:30 PM", "11:59 PM"]);
  assert.deepEqual([count(1, "phone"), count(0, "phone")], ["1 phone", "0 phones"]);
  assert.deepEqual([[], ["a"], ["a", "b"], ["a", "b", "c"]].map(list), ["", "a", "a and b", "a, b and c"]);
});

/* ---------- what is wrong ---------- */

test("nothing is said when nothing is wrong", () => {
  assert.deepEqual(said({}), []);
});

test("every kind of trouble is one sentence that leads to the part that puts it right", () => {
  assert.match(said({ event: null })[0]!, /^event: No event is active/);
  assert.match(said({ event: { ...event, practice: true, name: "Practice" } })[0]!, /^event: Practice is active, and it is only for practice\./);
  assert.match(said({ event: { ...event, starts: "2027-03-05", ends: "2027-03-06" } })[0]!, /^event: Test Regional ended on March 6\./);
  assert.match(said({ event: { ...event, matches: [] } })[0]!, /^event: Test Regional has no schedule yet\. Refresh the event, or type/);
  assert.match(said({ event: { ...event, matches: [] }, loaded: false })[0]!, /has no schedule yet\. Type the matches by hand\.$/);
  assert.deepEqual(said({ event: { ...event, matches: [], starts: "2027-04-01", ends: "2027-04-02" } }), [], "weeks before the event that is normal");
  const devices = [phone("Mia", 2), phone("Jonah", 0), phone("Theo", 1)];
  assert.match(said({ devices })[0]!, /^phones: 2 phones still hold reports or photos that are not here yet: Mia \(2\) and Theo \(1\)\. Take them/);
  assert.match(said({ devices: [phone("Mia", 2)] })[0]!, /^phones: 1 phone still holds .* Take it to a signal/);
  assert.deepEqual(said({ tables: { problem: "The table match_reports waits." } }), ["tables: The table match_reports waits."]);
});

test("a phone that nobody has heard of since a match was played is named, because it may hold reports", () => {
  const seen = (name: string, hours: number, more: Partial<Device> = {}): Device => ({ ...phone(name, 0), seenAt: before(hours), ...more });
  const match = (key: string, hours: number): Match => ({ key, time: (NOW - hours * HOUR) / 1000, red: [], blue: [] });
  const today = [match("qm1", 3), match("qm2", 2), match("qm3", -1)];
  const silent = (devices: Device[], matches = today) => said({ event: { ...event, matches }, devices });
  assert.deepEqual(silent([seen("Zoe", 5), seen("Mia", 0.5), seen("Theo", 1.5)]), [
    "phones: Zoe was last heard of before a match that is over by now. There may be reports on that phone that nobody here knows of.",
  ]);
  assert.match(silent([seen("Zoe", 5), seen("Mia", 18)])[0]!, /^phones: Zoe and Mia were last heard of before a match .* on those phones that/);
  assert.match(silent(["a", "b", "c", "d", "e", "f"].map(name => seen(name, 5)))[0]!, /^phones: a, b, c, d and 2 more were last heard of/);
  assert.deepEqual(silent([seen("Zoe", 1.5)]), [], "in the evening every phone that has sent its last report is fine");
  assert.deepEqual(silent([seen("Zoe", 0.9)], [match("qm1", 0.5)]), [], "in the stands an hour without signal is nothing");
  assert.deepEqual(silent([seen("Old", 24 * 30), seen("Link", 5, { joinedAt: null, seenAt: null })]), [], "not at this event");
  assert.deepEqual(silent([seen("Zoe", 5)], [{ ...match("qm1", 3), time: null }]), [], "without times nobody knows");
});

test("a backup that is missing, old or broken is said, with the sentence of the server when there is one", () => {
  const backup = (at: string | null, problem: string | null = null) => said({ backup: { at, copiedAt: null, problem } });
  assert.match(backup(null)[0]!, /^safety: There is no backup yet\./);
  assert.deepEqual(backup(before(35)), []);
  assert.match(backup(before(37))[0]!, /^safety: The last backup is from March 11 at 9:00 PM\./);
  assert.deepEqual(backup(before(1), "The second machine cannot be reached."), ["safety: The second machine cannot be reached."]);
  assert.deepEqual(said({ backup: null }), [], "development makes none, so there is nothing that anybody could put right");
});

test("uploads set aside are said as long as they are in the list", () => {
  const upload = (id: number) => ({ id, what: "A report from Mia", why: "This is not a report.", at: before(1) });
  assert.match(said({ aside: [upload(7), upload(5)] })[0]!, /^safety: 2 uploads were set aside, because the server could not take them as sent/);
  assert.match(said({ aside: [upload(8)] })[0]!, /^safety: 1 upload was set aside, because the server could not take it as sent/);
});

/* ---------- the match on the field ---------- */

test("a match is being played from two minutes before its time until eight minutes after it", () => {
  const time = NOW / 1000, match = (key: string, time: number | null) => ({ key, time, red: [], blue: [] });
  const matches = [match("qm1", time), match("qm2", time + 600), match("qm3", null)];
  const at = (minutes: number) => playedNow(matches, NOW + minutes * 60_000)?.key;
  assert.deepEqual([-3, -1, 0, 7, 8.1, 9, 17, 19].map(at), [undefined, "qm1", "qm1", "qm1", "qm2", "qm2", "qm2", undefined]);
  assert.equal(playedNow([{ ...matches[0]!, score: { red: 1, blue: 2 } }], NOW), undefined, "with a score it is over");
});

/* ---------- typing an event ---------- */

test("a new event gets a key from its name and its year, and never one that is taken", () => {
  const draft = { ...newDraft("2027-02-20"), name: "Winter Scrimmage 2027!" };
  assert.equal(keyFor(draft, []), "2027winterscrimmage");
  assert.equal(keyFor(draft, ["2027winterscrimmage", "2027winterscrimmage2"]), "2027winterscrimmage3");
  assert.equal(keyFor({ ...draft, name: " " }, []), "");
});

test("what nobody changed goes back exactly as the server has it, also when that changed meanwhile", () => {
  const draft = draftOf(event);
  assert.equal(isChanged(draft), false);
  const plain = ({ key, name, starts, ends, practice, teams, matches }: EventInfo) => ({ key, name, starts, ends, practice, teams, matches });
  assert.deepEqual(wishOf(draft, event.key, event), { event: plain(event), gone: { teams: 0, matches: 0 } });

  const later: EventInfo = {
    ...event, name: "Test Regional presented by nobody", teams: [...event.teams, { number: "9973", name: "Voltage Vikings" }],
    matches: [{ ...event.matches[0]!, time: NOW / 1000 + 999, red: ["9973"] }, event.matches[1]!, { key: "qm3", time: null, red: [], blue: [] }],
  };
  const mine = { ...draft, matches: draft.matches.replace("Q2", "Q2 9971 vs 9972") };
  assert.equal(isChanged(mine), true);
  assert.deepEqual(wishOf(mine, event.key, later), {
    event: { ...plain(later), matches: [later.matches[0], { ...event.matches[1]!, red: ["9971"], blue: ["9972"] }, later.matches[2]] },
    gone: { teams: 0, matches: 0 },
  });
});

test("what somebody took out is counted, so that a question can be asked first", () => {
  const draft = { ...draftOf(event), teams: "9971 Gear Grinders Two", matches: "" };
  const { event: next, gone } = wishOf(draft, event.key, event);
  assert.deepEqual([next.teams, next.matches, gone], [[{ number: "9971", name: "Gear Grinders Two" }], [], { teams: 1, matches: 2 }]);
});

test("when the day of a typed event moves, its times move along", () => {
  const typed: EventInfo = { ...event, starts: "2027-03-13", ends: "2027-03-13", matches: [event.matches[0]!] };
  const draft = { ...draftOf(typed), starts: "2027-03-20", ends: "2027-03-20" };
  assert.equal(wishOf(draft, typed.key, typed).event.matches[0]!.time, new Date(2027, 2, 20, 10, 0).getTime() / 1000);
});
