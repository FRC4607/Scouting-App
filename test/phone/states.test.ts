// The rules about states, without a browser.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Entry, Photo } from "../../src/app/phone/entries.ts";
import { afterHello, countOf, isSent, isWaiting, keptOf, marksOf, mayGo, type Now } from "../../src/app/phone/states.ts";
import type { Report } from "../../src/shared/types.ts";

const report = (revision = 1, answers: Report["answers"] = {}): Report => ({
  id: "r1", form: "d1", version: "v1", revision, event: "2027test", match: "qm1", team: "9971", seat: "red1", scout: "Avery",
  outcome: "played", answers, untapped: [], startedAt: "", savedAt: "",
});
const photo = (id: string, more: Partial<Photo> = {}): Photo =>
  ({ id, question: "q_front", label: "Front", sha256: "p" + id, sent: null, refused: 0, ...more });
const entry = (more: Partial<Entry> = {}): Entry => ({
  id: "r1", order: 1, ends: "2027-02-20", report: report(), hash: "h1", sent: null, theirs: 0, aside: null,
  draft: null, edit: "", page: 0, taps: [], photos: [], ...more,
});
const now = (here: string[] = [], more: Partial<Now> = {}): Now => ({ here: new Set(here), sending: null, failures: new Map(), ...more });
const proof = { store: "s1", at: "2027-02-20T15:00:00.000Z" };
const sent = { ...proof, revision: 1, hash: "h1" };

test("a report counts as sent only when the server confirmed this revision with this content", () => {
  assert.ok(isSent(entry({ sent })));
  assert.ok(!isSent(entry()));
  assert.ok(!isSent(entry({ sent, report: report(2), hash: "h2" })), "the scout has saved again");
  assert.ok(!isSent(entry({ sent: { ...sent, hash: "other" } })), "same revision, other content");
  assert.ok(isWaiting(entry({ sent, report: report(2), hash: "h2" })));
});

test("the states follow from the numbers: draft, waiting, sending, sent", () => {
  const state = (e: Entry, n = now()) => keptOf(e, n).state;
  assert.equal(state(entry({ report: null, draft: report() })), "draft");
  assert.equal(state(entry({ sent, draft: report(2) })), "draft", "a correction that is not finished yet");
  assert.equal(state(entry()), "waiting");
  assert.equal(state(entry(), now([], { sending: "r1" })), "sending");
  assert.equal(state(entry({ sent })), "sent");
});

test("a report is not sent while one of its photos still waits", () => {
  const e = entry({ sent, report: report(1, { q_front: ["a", "b"] }), photos: [photo("a", { sent: proof }), photo("b")] });
  assert.equal(keptOf(e, now(["a", "b"])).state, "waiting");
  assert.equal(keptOf(e, now(["a", "b"], { sending: "b" })).state, "sending");
  assert.deepEqual(countOf([e], new Set(["a", "b"])), { waiting: 1, attention: 0, unfinished: 0 });
  assert.equal(keptOf({ ...e, photos: e.photos.map(p => ({ ...p, sent: proof })) }, now()).state, "sent");
});

test("a photo without bytes, or one the server keeps refusing, is lost and named, and never sent or waiting", () => {
  const with2 = (second: Partial<Photo>) =>
    entry({ sent, report: report(1, { q_front: ["a", "b"] }), photos: [photo("a", { sent: proof }), photo("b", second)] });
  for (const [e, here] of [[with2({}), ["a"]], [with2({ refused: 3 }), ["a", "b"]]] as const) {
    const kept = keptOf(e, now([...here]));
    assert.deepEqual([kept.state, kept.photos[1]!.state], ["trouble", "lost"]);
    assert.equal(kept.trouble, "The photo for Front is lost. Take it again.");
    assert.deepEqual(countOf([e], new Set(here)), { waiting: 0, attention: 1, unfinished: 0 });
  }
  assert.equal(keptOf(with2({ refused: 2 }), now(["a", "b"])).photos[1]!.state, "waiting", "it may have been damaged on the way");
  assert.equal(keptOf(with2({ sent: proof, refused: 3 }), now()).state, "sent", "the server has it after all");
});

test("a lost photo the scout has taken out of the draft is trouble until the change is saved", () => {
  const e = entry({ sent, report: report(1, { q_front: ["a"] }), draft: report(2, { q_front: null }), photos: [photo("a")] });
  assert.equal(keptOf(e, now()).state, "trouble");
  assert.equal(keptOf({ ...e, report: e.draft, draft: null }, now()).trouble, null);
});

test("a server that has a newer copy of a report is shown as trouble, not as sent", () => {
  const kept = keptOf(entry({ theirs: 5 }), now());
  assert.equal(kept.state, "trouble");
  assert.match(kept.trouble!, /newer copy/);
  assert.deepEqual(countOf([entry({ theirs: 5 })], new Set()), { waiting: 0, attention: 1, unfinished: 0 });
});

test("a report the server fails with again and again still waits, and the scout reads why", () => {
  const kept = keptOf(entry(), now([], { failures: new Map([["r1", 3]]) }));
  assert.equal(kept.state, "waiting", "nobody has to do anything about it");
  assert.match(kept.trouble!, /It is safe on this phone/);
  assert.deepEqual(countOf([entry()], new Set()), { waiting: 1, attention: 0, unfinished: 0 });
});

test("hello takes back what the server lost, and never makes a report sent by itself", () => {
  const none = { reports: [], photos: [], versions: [] }, e = entry({ report: report(1, { q_front: ["a"] }), photos: [photo("a")] });
  const asked = new Set(["a"]);
  const fine = afterHello(e, asked, none, proof);
  assert.equal(fine.sent, null, "the server may lack nothing because it has a newer copy");
  assert.deepEqual(fine.photos[0]!.sent, proof, "photos are compared by their hash");
  const lost = afterHello({ ...fine, sent, theirs: 0 }, asked, { reports: ["r1"], photos: ["a"], versions: [] }, proof);
  assert.deepEqual([lost.sent, lost.photos[0]!.sent], [null, null]);
});

test("the first proof stays, and a restored backup asks for a new one", () => {
  const none = { reports: [], photos: [], versions: [] }, e = entry({ sent }), later = { store: "s1", at: "2027-02-20T18:00:00.000Z" };
  assert.equal(afterHello(e, new Set(), none, later), e, "nothing new, so nothing is written");
  assert.deepEqual(afterHello(e, new Set(), none, { ...later, store: "s2" }).sent, { ...sent, store: "s2", at: later.at });
});

test("a copy may go only when the event is over and a backup of the same server is later than every proof", () => {
  const later = { store: "s1", at: "2027-02-20T16:00:00.000Z" };
  const e = entry({ sent, report: report(1, { q_front: ["a"] }), photos: [photo("a", { sent: later })] });
  const server = { store: "s1", backedUpAt: "2027-02-21T03:00:00Z", now: "2027-02-22T10:00:00Z", event: "2027next" };
  assert.ok(mayGo(e, server));
  assert.ok(!mayGo(e, { ...server, event: "2027test" }), "the event is still the chosen one");
  assert.ok(!mayGo(e, { ...server, now: "2027-02-20T20:00:00Z" }), "the event still runs");
  assert.ok(!mayGo(e, { ...server, backedUpAt: null }), "there is no backup");
  assert.ok(!mayGo(e, { ...server, backedUpAt: "2027-02-20T15:30:00Z" }), "the photo came after the backup");
  assert.ok(!mayGo(e, { ...server, store: "s2" }), "a backup was put back since, so a newer backup may lack the report");
  assert.ok(!mayGo(e, { ...server, now: null }), "the server did not say what time it is");
  assert.ok(!mayGo({ ...e, draft: report(2) }, server), "a draft");
  assert.ok(!mayGo({ ...e, sent: null }, server), "not sent");
  assert.ok(!mayGo({ ...e, photos: [photo("a")] }, server), "a photo that is not sent");
  assert.ok(!mayGo({ ...e, sent: { ...sent, at: null } }, server), "nobody knows when it was confirmed");
});

test("a report the server has only set aside stays on the phone, because a person may still need it", () => {
  const server = { store: "s1", backedUpAt: "2027-02-21T03:00:00Z", now: "2027-02-22T10:00:00Z", event: "2027next" };
  assert.ok(mayGo(entry({ sent }), server));
  assert.ok(!mayGo(entry({ sent, aside: "Another phone made this report." }), server));
});

test("the marks of a list change with every revision and every photo", () => {
  const held = { id: "r1", revision: 1, hash: "h1", form: "", version: "", event: "", match: null, team: null, seat: null };
  assert.deepEqual(marksOf([held], [{ id: "a", report: "r1", sha256: "" }]), ["r1 1 h1", "a"]);
  assert.notDeepEqual(marksOf([held], []), marksOf([{ ...held, revision: 2 }], []));
});
