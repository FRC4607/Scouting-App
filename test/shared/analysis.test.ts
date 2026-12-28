// Shared Picklist & Match Planner math: dynamic COPR/Prior/EPA blending, percentiles, human scouting merge, and match cards.
import assert from "node:assert/strict";
import { test } from "node:test";
import { blendWeights, formatMetric, picklistFrom, plannerFrom, quantile, tierOf } from "../../src/shared/analysis.ts";
import { checkDoc } from "../../src/shared/check.ts";
import { isSound } from "../../src/shared/doc.ts";
import { replay } from "../../src/shared/draft.ts";
import { questionsIn, resultsFrom } from "../../src/shared/results.ts";
import { byPlay } from "../../src/shared/schedule.ts";
import type { Design, Row } from "../../src/shared/api.ts";
import type { EventAnalysis, EventInfo, FormDoc, LookDoc } from "../../src/shared/types.ts";

const form: FormDoc = {
  kind: "form",
  title: "Match",
  about: "robot",
  pages: [{
    id: "p1",
    title: "Match",
    items: [
      { id: "q_drive", type: "rating", label: "Driver rank", width: "full", column: "driver_rank", set: { low: "Worst", high: "Best" } },
      { id: "q_def", type: "rating", label: "Defense rank", width: "full", column: "defense_rank", set: { low: "Worst", high: "Best", extra: "No defense" } },
      { id: "q_brk", type: "yesno", label: "Broke down?", width: "full", column: "breakdown", set: {} },
      { id: "q_notes", type: "text", label: "Comments", width: "full", column: "comments", set: {} },
    ],
  }],
};

const design: Design = {
  id: "d_match",
  slug: "match",
  kind: "form",
  position: 0,
  live: { id: "v1", design: "d_match", number: 1, doc: form, hash: "h", needs: [], note: "", by: "Sam", at: "" },
  asked: [
    { id: "q_drive", type: "rating", kind: "number", column: "driver_rank", label: "Driver rank", extra: "", words: {}, options: [], fixed: {}, since: 1, until: null },
    { id: "q_def", type: "rating", kind: "number", column: "defense_rank", label: "Defense rank", extra: "No defense", words: {}, options: [], fixed: {}, since: 1, until: null },
    { id: "q_brk", type: "yesno", kind: "yesno", column: "breakdown", label: "Broke down?", extra: "", words: {}, options: [], fixed: {}, since: 1, until: null },
    { id: "q_notes", type: "text", kind: "text", column: "comments", label: "Comments", extra: "", words: {}, options: [], fixed: {}, since: 1, until: null },
  ],
};

const event: EventInfo = {
  key: "2026mnmi2",
  name: "10,000 Lakes Regional",
  starts: "2026-03-26",
  ends: "2026-03-28",
  practice: false,
  updatedAt: null,
  teams: [
    { number: "4607", name: "CIS" },
    { number: "254", name: "Cheesy Poofs" },
    { number: "118", name: "Robonauts" },
    { number: "9999", name: "Rookie" },
  ],
  matches: [
    { key: "qm1", time: 1000, blue: ["4607", "254", "118"], red: ["9999"], score: { blue: 140, red: 60 } },
    { key: "qm2", time: 2000, blue: ["9999"], red: ["4607", "254", "118"] },
  ],
};

const row = (id: string, match: string, team: string, answers: Row["answers"]): Row => ({
  id, number: 1, counted: true, form: "d_match", match, team, seat: "blue1", scout: "Avery", outcome: "played", answers, savedAt: "",
});

test("blendWeights matches FRC4607 dynamic qual progress with and without prior COPR", () => {
  const withPrior = (playedQuals: number, totalQuals: number): EventAnalysis => ({
    playedQuals, totalQuals, priorsLoaded: true, updatedAt: "2026-03-27T12:00:00Z",
    teams: { "4607": { copr: { auto: 10, teleop: 20, endgame: 10 }, priorCopr: { auto: 8, teleop: 18, endgame: 8 }, epa: { auto: 9, teleop: 19, endgame: 9 }, hasPrior: true } },
  });
  const noPrior = (playedQuals: number, totalQuals: number): EventAnalysis => ({
    playedQuals, totalQuals, priorsLoaded: true, updatedAt: "2026-03-27T12:00:00Z",
    teams: { "4607": { copr: { auto: 10, teleop: 20, endgame: 10 }, epa: { auto: 9, teleop: 19, endgame: 9 }, hasPrior: false } },
  });

  // Start of event (0/60): with prior -> 0% current, 75% prior, 25% EPA
  assert.deepEqual(
    [blendWeights(withPrior(0, 60)).coprPct, blendWeights(withPrior(0, 60)).priorCoprPct, blendWeights(withPrior(0, 60)).epaPct],
    [0, 75, 25],
  );
  // Start of event without prior -> 0% current, 0% prior, 100% EPA
  assert.deepEqual(
    [blendWeights(noPrior(0, 60)).coprPct, blendWeights(noPrior(0, 60)).priorCoprPct, blendWeights(noPrior(0, 60)).epaPct],
    [0, 0, 100],
  );
  // Halfway (30/60): with prior -> 38% current, 38% prior, 25% EPA
  const mid = blendWeights(withPrior(30, 60));
  assert.equal(mid.currentCoprWeight, 0.375);
  assert.equal(mid.priorCoprWeight, 0.375);
  assert.equal(mid.epaWeight, 0.25);
  // End of quals (60/60): 75% current, 0% prior, 25% EPA
  const end = blendWeights(withPrior(60, 60));
  assert.deepEqual([end.coprPct, end.priorCoprPct, end.epaPct], [75, 0, 25]);
});

test("picklistFrom matches FRC4607 blend math, redistributes first-event prior weight to EPA, and merges live scouting", () => {
  const analysis: EventAnalysis = {
    playedQuals: 30,
    totalQuals: 60, // alpha = 0.5 -> cur 0.375, prior 0.375, epa 0.25
    priorsLoaded: true,
    updatedAt: "2026-03-27T15:00:00Z",
    teams: {
      // Has current, prior, and EPA: auto = 0.375*20 + 0.375*12 + 0.25*16 = 7.5 + 4.5 + 4.0 = 16.0
      "4607": {
        copr: { auto: 20, teleop: 40, endgame: 20 },
        priorCopr: { auto: 12, teleop: 32, endgame: 12 },
        epa: { auto: 16, teleop: 36, endgame: 16 },
        fouls: 4, priorFouls: 8, dpr: 30, priorDpr: 40, hasPrior: true,
      },
      // First event (no prior): prior weight 0.375 moves to EPA (0.25 + 0.375 = 0.625)
      // auto = 0.375*24 + 0.625*16 = 9.0 + 10.0 = 19.0
      "254": {
        copr: { auto: 24, teleop: 56, endgame: 24 },
        epa: { auto: 16, teleop: 48, endgame: 16 },
        fouls: 2, dpr: 22, hasPrior: false,
      },
      // Missing Statbotics EPA: renormalizes cur (0.375) + prior (0.375) -> 50/50 instead of dragging down 25%
      "118": {
        copr: { auto: 10, teleop: 20, endgame: 10 },
        priorCopr: { auto: 20, teleop: 30, endgame: 20 },
        fouls: 6, dpr: 50, hasPrior: true,
      },
      // Negative COPR clipped at 0
      "9999": {
        copr: { auto: -5, teleop: 10, endgame: -2 },
        epa: { auto: 4, teleop: 8, endgame: -3 },
        hasPrior: false,
      },
    },
  };

  const rows = [
    row("r1", "qm1", "4607", { q_drive: 5, q_def: 4, q_brk: false, q_notes: "Fast intake" }),
    row("r2", "qm2", "4607", { q_drive: 4, q_def: "na", q_brk: true, q_notes: "Lost bumper" }),
    row("r3", "qm1", "254", { q_drive: 5, q_def: 5, q_brk: false, q_notes: "" }),
  ];
  const results = resultsFrom(rows, questionsIn([design]), event);
  const pl = picklistFrom(results, analysis);
  const byTeam = new Map(pl.teams.map(t => [t.team, t]));

  assert.deepEqual(
    [byTeam.get("4607")!.auto, byTeam.get("4607")!.teleop, byTeam.get("4607")!.endgame, byTeam.get("4607")!.score],
    [16, 36, 16, 68],
  );
  assert.deepEqual([byTeam.get("4607")!.fouls, byTeam.get("4607")!.dpr], [6, 35]);
  assert.deepEqual(
    [byTeam.get("4607")!.driveRank, byTeam.get("4607")!.defenseRank, byTeam.get("4607")!.breakdowns, byTeam.get("4607")!.commentsText],
    [4.5, 4, 1, "Fast intake | Lost bumper"],
  );
  assert.equal(byTeam.get("4607")!.isFirstEvent, false);

  assert.equal(byTeam.get("254")!.auto, 19);
  assert.equal(byTeam.get("254")!.isFirstEvent, true);
  assert.equal(pl.teams[0]!.team, "254", "highest blended score ranks first");

  // Missing EPA renormalizes cleanly to 50/50 between current and prior COPR
  assert.deepEqual([byTeam.get("118")!.auto, byTeam.get("118")!.teleop, byTeam.get("118")!.endgame], [15, 25, 15]);
  // Negative COPR and negative endgame EPA clipped at 0: auto = 0.375*0 + 0.625*4 = 2.5; endgame = 0
  assert.deepEqual([byTeam.get("9999")!.auto, byTeam.get("9999")!.endgame], [2.5, 0]);
});

test("quantile, tierOf and formatMetric handle percentiles and lower-is-better inversion", () => {
  assert.equal(quantile([10, 20, 30, 40], 0.25), 17.5);
  assert.equal(quantile([10, 20, 30, 40], 0.75), 32.5);
  const dist = { total: { p25: 30, p75: 70 }, fouls: { p25: 2, p75: 8 }, dpr: { p25: 20, p75: 40 } };
  assert.equal(tierOf("total", 75, dist), "top");
  assert.equal(tierOf("total", 25, dist), "low");
  assert.equal(tierOf("total", 50, dist), "mid");
  assert.equal(tierOf("fouls", 1.5, dist), "top", "lower fouls is better");
  assert.equal(tierOf("fouls", 9, dist), "low");
  assert.equal(tierOf("dpr", 18, dist), "top", "lower DPR is better");
  assert.equal(tierOf("dpr", 45, dist), "low");
  assert.deepEqual([formatMetric(null), formatMetric(12), formatMetric(12.34)], ["—", "12", "12.3"]);
});

test("plannerFrom builds played and upcoming match cards with alliance detection and totals", () => {
  const analysis: EventAnalysis = {
    playedQuals: 1, totalQuals: 2, priorsLoaded: true, updatedAt: "2026-03-27T15:00:00Z",
    teams: {
      "4607": { epa: { auto: 10, teleop: 30, endgame: 10 }, hasPrior: true },
      "254": { epa: { auto: 15, teleop: 40, endgame: 15 }, hasPrior: false },
      "118": { epa: { auto: 10, teleop: 20, endgame: 10 }, hasPrior: true },
      "9999": { epa: { auto: 5, teleop: 10, endgame: 5 }, hasPrior: false },
    },
  };
  const results = resultsFrom([], questionsIn([design]), event);
  const plan = plannerFrom(results, analysis, "4607");
  assert.equal(plan.matches.length, 2);
  const [q1, q2] = plan.matches;
  assert.deepEqual([q1!.label, q1!.alliance, q1!.played, q1!.winner, q1!.blueActual, q1!.redActual], ["Q1", "blue", true, "blue", 140, 60]);
  assert.deepEqual([q1!.blueTotal, q1!.redTotal], [160, 20]);
  assert.deepEqual([q2!.label, q2!.alliance, q2!.played, q2!.winner], ["Q2", "red", false, null]);
  assert.equal(q1!.blue.find(t => t.team === "254")!.isFirstEvent, true);
  assert.equal(q1!.blue.find(t => t.team === "4607")!.isFirstEvent, false);
});

/* ---------- P0 regression guards ---------- */

test("draft edits block prototype-polluting keys and byPlay never returns NaN for invalid keys", () => {
  assert.equal(isSound({ do: "set", part: "", key: "__proto__", to: { polluted: true } }), false);
  assert.equal(isSound({ do: "set", part: "", key: "set.constructor", to: "x" }), false);
  assert.equal(isSound({ do: "set", part: "", key: "set.prototype", to: "x" }), false);
  const after = replay(form, [
    { do: "set", part: "", key: "__proto__", to: { evil: true } },
    { do: "set", part: "q_drive", key: "set.toString", to: "bad" },
  ]) as FormDoc;
  assert.equal(({} as Record<string, unknown>).evil, undefined);
  assert.equal(Object.hasOwn(after.pages[0]!.items[0]!.set, "toString"), false);
  assert.equal(Number.isNaN(byPlay(null, "invalid")), false);
  assert.equal(Number.isNaN(byPlay("bad1", "bad2")), false);
});

test("checkDoc detects oversized JPEG and WebP decompression bombs in look logos in addition to PNG", () => {
  const baseLook: LookDoc = {
    kind: "look", app: "Test", logo: "", preset: "hex", ground: "#171717", panel: "#262626", ink: "#ffffff",
    soft: "#bdbdbd", line: "#444444", accent: "#0b5cad", radius: 6, size: "normal", edge: 1,
  };
  const isRejected = (logo: string) => checkDoc({ ...baseLook, logo }, []).some(s => /too large/i.test(s.says));

  // Minimal JPEG with SOF0 header: height=5000, width=5000 -> 25M pixels (> 16M limit)
  const jpegBomb = new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xc0, 0x00, 0x11, 0x08, // SOF0, len 17, precision 8
    0x13, 0x88, // height 5000
    0x13, 0x88, // width 5000
    0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  assert.equal(isRejected("data:image/jpeg;base64," + Buffer.from(jpegBomb).toString("base64")), true);

  // Small JPEG 100x100 -> allowed
  const jpegSmall = new Uint8Array([
    0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0x64, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
  assert.equal(isRejected("data:image/jpeg;base64," + Buffer.from(jpegSmall).toString("base64")), false);

  // Minimal WebP VP8X header: width = 5000 (4999 = 0x001387 LE), height = 5000 (4999 = 0x001387 LE)
  const webpBomb = new Uint8Array(30);
  webpBomb.set(Buffer.from("RIFF"), 0);
  webpBomb.set(Buffer.from("WEBP"), 8);
  webpBomb.set(Buffer.from("VP8X"), 12);
  webpBomb[24] = 0x87; webpBomb[25] = 0x13; webpBomb[26] = 0x00; // width - 1 = 4999
  webpBomb[27] = 0x87; webpBomb[28] = 0x13; webpBomb[29] = 0x00; // height - 1 = 4999
  assert.equal(isRejected("data:image/webp;base64," + Buffer.from(webpBomb).toString("base64")), true);
});
