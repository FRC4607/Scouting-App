// The parts of the Setup screen that need no browser: what is wrong, and what goes to the server after typing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, clockOf, dayInWords, daysInWords, moment } from "../../src/app/common/times.ts";
import { draftOf, isChanged, keyFor, newDraft, wishOf } from "../../src/app/setup/event/draft.ts";
import { notesOf, problemsOf } from "../../src/app/setup/rightNow.ts";
import { placeOf, stateOf, workOn, type Design } from "../../src/app/setup/words.ts";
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
  ({ id: name, name, admin: false, adminUntil: null, app: null, seenAt: before(1), joinedAt: before(5), waiting, unfinished: 0 });
const fine: Status = {
  teamCode: "ABCD-EFGH", event, events: [], seats: {}, devices: [phone("Mia", 0)], designs: [], aside: [], loaded: true, tba: true, links: false, odd: 0,
  backup: { at: before(7), copiedAt: before(7), problem: null }, tables: { problem: null }, changedAt: before(6), strays: null, canStore: true, room: 1e11,
};
const said = (change: Partial<Status>) => problemsOf({ ...fine, ...change }, NOW).map(({ part, says }) => part + ": " + says);
/** Where the lines lead to: to another screen, or to a part of this one. The one about the event board is there on every day with matches. */
const waysOf = (change: Partial<Status>) => [...problemsOf({ ...fine, ...change }, NOW), ...notesOf({ ...fine, ...change }, NOW)]
  .map(({ link, part }) => link?.[0] ?? part).filter(way => way !== "/results/board");
const design = (slug: string, more: Partial<Design> = {}): Design => ({
  slug, kind: "form", title: slug, live: { number: 2, by: "Priya", at: before(1) }, versions: 2, hasNewer: false, isAway: false, changes: 0, draft: null,
  about: "robot", gaps: 0, ...more,
});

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
  assert.deepEqual([said({}), notesOf({ ...fine, event: { ...event, matches: [] } }, NOW)], [[], []]);
});

test("which reports are missing the event board says, so Setup leads there as soon as there are matches, also when all is in order", () => {
  const notes = (more: Partial<EventInfo>) => notesOf({ ...fine, event: { ...event, ...more } }, NOW).map(({ says, link }) => [says, link?.[0]]);
  assert.deepEqual(notes({}), [["The event board says which reports are missing.", "/results/board"]]);
  assert.deepEqual([notes({ practice: true }), notes({ starts: "2027-04-14", ends: "2027-04-16" })], [[], []], "practice, and long before the event");
});

test("what is broken stands first and has the sign for it, then follows what to do, and nothing is said twice", () => {
  const lines = problemsOf({
    ...fine, canStore: false, room: 1e8, backup: { at: before(1), copiedAt: null, problem: "The second machine cannot be reached." }, tables: { problem: "A table waits." },
    event: { ...event, matches: [] }, devices: [phone("Mia", 2)], changedAt: before(0.5), strays: { event: "practice", count: 2 }, odd: 1,
    aside: [{ id: 1, what: "", why: "", at: before(1) }], designs: [design("team", { kind: "page", gaps: 5 })],
  }, NOW);
  assert.deepEqual(lines.map(({ part, icon }) => (icon === "alert" ? "broken: " : "") + part), [
    "broken: safety", "broken: safety", "broken: tables", "event", "phones", "phones", "tables", "tables", "safety", "forms",
  ]);
  assert.equal(new Set(lines.map(({ says }) => says)).size, lines.length);
});

test("a server that cannot store anything, or soon has no room, says so before everything else", () => {
  assert.deepEqual(said({ canStore: false, room: 1e8 }), ["safety: The server cannot store anything. Its disk may be full."], "once is enough");
  assert.deepEqual(said({ room: 1.44e9 }), ["safety: The disk of the server is almost full. Only 1.4 GB are left."]);
  assert.deepEqual([said({ room: 2.1e9 }), said({ room: null })], [[], []]);
});

test("reports that went to another event are counted, with a way to them", () => {
  const events = [{ key: "practice", name: "Practice", starts: "", ends: "", practice: true }];
  assert.deepEqual(said({ strays: { event: "practice", count: 2 }, events }), ["tables: 2 reports from Test Regional went to Practice, so they do not count here. Move them."]);
  assert.deepEqual(said({ strays: { event: "2027old", count: 1 } }), ["tables: 1 report from Test Regional went to 2027old, so it does not count here. Move it."]);
  assert.deepEqual(waysOf({ strays: { event: "practice", count: 2 } }), ["/reports#practice"]);
});

test("on a day of the event it says how many devices still have old forms, once those with signal had time to get the new ones", () => {
  const seen = (name: string, hours: number, more: Partial<Device> = {}): Device => ({ ...phone(name, 0), seenAt: before(hours), ...more });
  const devices = [seen("Tablet 1", 14), seen("Tablet 2", 3), seen("Mia", 1), seen("Gone", 24 * 30), seen("Link", 0, { seenAt: null, joinedAt: null })];
  const old = (more: Partial<Status>) => said({ devices, event: { ...event, matches: [{ ...event.matches[0]!, time: NOW / 1000 + 3600 }] }, changedAt: before(2), ...more }).filter(says => /still have|still has/.test(says));
  assert.deepEqual(old({}), ["phones: 2 devices still have the forms and the schedule from before 8:00 AM. Take them to a signal once."]);
  assert.deepEqual(old({ changedAt: before(10) }), ["phones: 1 device still has the forms and the schedule from before 12:00 AM. Take it to a signal once."]);
  assert.deepEqual(old({ changedAt: before(13) }), ["phones: 1 device still has the forms and the schedule from before March 12 at 9:00 PM. Take it to a signal once."]);
  assert.deepEqual(old({ changedAt: before(0.2) }), [], "phones with signal get them within some minutes");
  for (const more of [{ practice: true }, { starts: "2027-04-01", ends: "2027-04-02" }]) assert.deepEqual(old({ event: { ...event, ...more } }), [], "then nobody needs them yet");
});

test("tiles that nobody answers any more and changes that nobody has published lead into the editor, or to the list when there are several", () => {
  const team = design("team", { kind: "page", title: "Team page", gaps: 5 }), board = design("board", { kind: "page", title: "Event board", gaps: 1 });
  assert.deepEqual(said({ designs: [design("match"), team] }), ["forms: Team page has 5 tiles about questions that nobody is asked any more."]);
  assert.deepEqual(said({ designs: [board, team] }), ["forms: Event board has 1 tile and Team page has 5 tiles about questions that nobody is asked any more."]);
  assert.deepEqual([waysOf({ designs: [team] }), waysOf({ designs: [board, team] })], [["/edit/team"], ["forms"]]);

  const pit = design("pit", { title: "Pit", changes: 1 }), climb = design("climb", { title: "Climb", changes: 3, live: null, versions: 0, isAway: true });
  const notes = (...designs: Design[]) => notesOf({ ...fine, designs }, NOW).slice(1).map(({ says }) => says); // below the one about the event board
  assert.deepEqual([said({ designs: [pit] }), notes(pit), waysOf({ designs: [pit] })], [[], ["Not published yet: 1 change in Pit."], ["/edit/pit"]], "it is no fault");
  assert.deepEqual(notes(pit, climb, design("look", { kind: "look", changes: 2 })), ["Not published yet: 1 change in Pit, Climb and 2 changes in the look."]);
  assert.deepEqual(notes({ ...pit, isAway: true }), [], "what is off the phones can wait");
});

/* ---------- forms and screens ---------- */

test("under a form about a robot stands what Start scouting does with it, and the first one on the phones is the one it opens", () => {
  const away = design("Old", { isAway: true }), match = design("Match"), extra = design("Match 2027"), all = [away, design("Pit", { about: "team" }), match, extra];
  assert.deepEqual(all.map(one => placeOf(one, all)), [
    "", "", "Start scouting opens this form.", "Start scouting opens Match, because it stands above this one. Scouts find this one on a card below.",
  ]);
  const screen = (slug: string, about: Design["about"]) => design(slug, { kind: "page", about });
  const screens = [match, screen("Team page", "team"), screen("Teams", "event"), screen("Board", "event")];
  assert.deepEqual(screens.map(one => placeOf(one, screens)), ["Start scouting opens this form.", "", "Results opens this screen.", ""]);
});

test("a version says who has published it, and the first one that it came with the app", () => {
  const by = (who: string) => stateOf(design("match", { live: { number: 1, by: who, at: before(7) } }), NOW);
  assert.deepEqual([by("Priya"), by("First start")], ["Version 1 by Priya, today at 3:00 AM", "Version 1, as it came with the app"]);
  const work = (by: string) => workOn(design("climb", { draft: { by, at: before(0.05) } }), "Sam", NOW);
  assert.deepEqual([work("Priya"), work("sam")], ["Priya has worked on it, the last time 3 minutes ago.", "You have worked on it, the last time 3 minutes ago."]);
});

test("every kind of trouble is one sentence that leads to the part that puts it right", () => {
  assert.match(said({ event: null })[0]!, /^event: No event is active/);
  assert.match(said({ event: { ...event, practice: true, name: "Practice" } })[0]!, /^event: Practice is active, and it is only for practice\./);
  assert.match(said({ event: { ...event, starts: "2027-03-05", ends: "2027-03-06" } })[0]!, /^event: Test Regional ended on March 6\./);
  assert.match(said({ event: { ...event, matches: [] } })[0]!, /^event: Test Regional has no schedule yet\. It comes by itself when The Blue Alliance has it, .* Or type it by hand\.$/);
  assert.match(said({ event: { ...event, matches: [] }, loaded: false })[0]!, /has no schedule yet\. Type it by hand\.$/);
  assert.deepEqual(said({ event: { ...event, matches: [], starts: "2027-04-01", ends: "2027-04-02" } }), [], "weeks before the event that is normal");
  const devices = [phone("Mia", 2), phone("Jonah", 0), phone("Theo", 1)];
  assert.match(said({ devices })[0]!, /^phones: 2 phones still hold reports or photos that are not here yet: Mia \(2\) and Theo \(1\)\. Take them/);
  assert.match(said({ devices: [phone("Mia", 2)] })[0]!, /^phones: 1 phone still holds .* Take it to a signal/);
  assert.deepEqual(said({ tables: { problem: "The table match_reports waits." } }), ["tables: The table match_reports waits."]);
});

test("a phone that nobody has heard of for an hour is named, because it may hold reports, unless nothing was played since", () => {
  const seen = (name: string, hours: number, more: Partial<Device> = {}): Device => ({ ...phone(name, 0), seenAt: before(hours), ...more });
  const match = (key: string, hours: number): Match => ({ key, time: (NOW - hours * HOUR) / 1000, red: [], blue: [] });
  const today = [match("qm1", 3), match("qm2", 2), match("qm3", -1)];
  const silent = (devices: Device[], matches = today) => said({ event: { ...event, matches }, devices });
  assert.deepEqual(silent([seen("Zoe", 5), seen("Mia", 0.5), seen("Theo", 1.5)]), [
    "phones: Zoe was last heard of more than an hour ago. There may be reports on that phone that nobody here knows of.",
  ]);
  assert.match(silent([seen("Zoe", 5), seen("Mia", 4)])[0]!, /^phones: Zoe and Mia were last heard of more than an hour ago\. .* on those phones that/);
  assert.match(silent([seen("Zoe", 5), seen("Mia", 18), seen("Theo", 20)])[0]!,
    /^phones: Zoe was last heard of more than an hour ago, and 2 other phones yesterday or before\. .* on those phones that/, "the one from today is not lost among them");
  assert.match(silent([seen("Mia", 18)])[0]!, /^phones: Mia was last heard of yesterday or before\. .* on that phone that/);
  assert.match(silent(["a", "b", "c", "d", "e", "f"].map(name => seen(name, 5)))[0]!, /^phones: a, b, c, d and 2 more were last heard of/);
  assert.deepEqual(silent([seen("Zoe", 1.5)]), [], "in the evening every phone that has sent its last report is fine");
  assert.deepEqual(silent([seen("Zoe", 0.9)], [match("qm1", 0.5)]), [], "in the stands an hour without signal is nothing");
  assert.deepEqual(silent([seen("Old", 24 * 30), seen("Link", 5, { joinedAt: null, seenAt: null })]), [], "not at this event");
  const [holds, ...others] = silent([seen("Zoe", 5, { waiting: 2 })]);
  assert.match(holds!, /^phones: 1 phone still holds .* Zoe \(2\)/);
  assert.deepEqual(others, [], "once is enough");
  for (const matches of [[match("qm1", -20)], [{ ...match("qm1", 3), time: null }]])
    assert.match(silent([seen("Tess", 5), seen("Mia", 0.5)], matches)[0]!, /^phones: Tess was last/, "in the pits, or without times");
});

test("a backup that is missing, old or broken is said, with the sentence of the server when there is one", () => {
  const backup = (at: string | null, problem: string | null = null) => said({ backup: { at, copiedAt: null, problem } });
  assert.match(backup(null)[0]!, /^safety: There is no backup yet\./);
  const first = problemsOf({ ...fine, event: null, backup: { at: null, copiedAt: null, problem: null } }, NOW);
  assert.deepEqual(first.map(({ part, icon }) => [part, icon]), [["event", "clock"], ["safety", "archive"]], "on the first day nothing is broken, and there is something else to do first");
  assert.deepEqual(backup(before(35)), []);
  assert.match(backup(before(37))[0]!, /^safety: The last backup is from March 11 at 9:00 PM\./);
  assert.deepEqual(backup(before(1), "The second machine cannot be reached."), ["safety: The second machine cannot be reached."]);
  assert.deepEqual(said({ backup: null }), [], "development makes none, so there is nothing that anybody could put right");
});

test("reports that a person has to look at are counted, and lead to the list of them", () => {
  assert.deepEqual([said({ odd: 1 }), said({ odd: 3 })], [["tables: 1 report needs a look."], ["tables: 3 reports need a look."]]);
  assert.deepEqual(waysOf({ odd: 3 }), ["/reports#look"]);
});

test("uploads set aside are said as long as they are in the list", () => {
  const upload = (id: number) => ({ id, what: "A report from Mia", why: "This is not a report.", at: before(1) });
  assert.match(said({ aside: [upload(7), upload(5)] })[0]!, /^safety: 2 uploads were set aside, because the server could not take them as sent/);
  assert.match(said({ aside: [upload(8)] })[0]!, /^safety: 1 upload was set aside, because the server could not take it as sent/);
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
