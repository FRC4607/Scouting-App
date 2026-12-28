// Server-side TBA COPR/OPR/match-climb/prior-event + Statbotics EPA pipeline, ourTeam setting, and P0 server guards.
import assert from "node:assert/strict";
import type { Bundle, NewResults, Status } from "../../src/shared/api.ts";
import { eventAnalysis } from "../../src/server/db/events.ts";
import { parseCoprs, refreshAnalysis } from "../../src/server/tba.ts";
import { makeApp } from "../help/app.ts";
import { onBoth } from "../help/db.ts";
import { listen } from "../help/ports.ts";

onBoth("refreshAnalysis fetches 2026 REBUILT COPRs, climbs, OPRs, once-per-event priors, and Statbotics EPA", async db => {
  const askedTba: string[] = [];
  const tbaServer = await listen((req, res) => {
    askedTba.push(req.url!);
    const json = (data: unknown, etag?: string) => {
      if (etag && req.headers["if-none-match"] === etag) return void res.writeHead(304).end();
      res.writeHead(200, { "content-type": "application/json", ...(etag && { etag }) }).end(JSON.stringify(data));
    };
    const routes: Record<string, [unknown, string?]> = {
      "/event/2026mnmi2/simple": [{ key: "2026mnmi2", name: "10,000 Lakes", start_date: "2026-03-26", end_date: "2026-03-28" }],
      "/event/2026mnmi2/teams/simple": [
        [
          { key: "frc4607", nickname: "CIS", name: "CIS" },
          { key: "frc254", nickname: "Cheesy Poofs", name: "Cheesy Poofs" },
        ],
      ],
      "/event/2026mnmi2/matches/simple": [
        [
          {
            key: "2026mnmi2_qm1", time: 1000, predicted_time: null,
            alliances: { red: { team_keys: ["frc4607"], score: 80 }, blue: { team_keys: ["frc254"], score: 90 } },
          },
          {
            key: "2026mnmi2_qm2", time: 2000, predicted_time: null,
            alliances: { red: { team_keys: ["frc254"], score: -1 }, blue: { team_keys: ["frc4607"], score: -1 } },
          },
        ],
      ],
      "/event/2026mnmi2/matches": [
        [
          {
            key: "2026mnmi2_qm1", comp_level: "qm", match_number: 1,
            alliances: { red: { team_keys: ["frc4607"], score: 80 }, blue: { team_keys: ["frc254"], score: 90 } },
            score_breakdown: {
              red: { autoTowerRobot1: "Level1", endGameTowerRobot1: "Level2" }, // +15 auto, +20 endgame
              blue: { autoTowerRobot1: "None", endGameTowerRobot1: "Level3" }, // +0 auto, +30 endgame
            },
          },
          {
            key: "2026mnmi2_qm2", comp_level: "qm", match_number: 2,
            alliances: { red: { team_keys: ["frc254"], score: -1 }, blue: { team_keys: ["frc4607"], score: -1 } },
            score_breakdown: null,
          },
        ],
        '"m-etag-1"',
      ],
      "/event/2026mnmi2/coprs": [
        {
          "Hub Auto Fuel Count": { frc4607: 10, frc254: 14 },
          "Hub Teleop Fuel Count": { frc4607: 30, frc254: 45 },
          "Hub Endgame Fuel Count": { frc4607: 5, frc254: 8 },
          foulPoints: { frc4607: 3, frc254: 1 },
        },
        '"c-etag-1"',
      ],
      "/event/2026mnmi2/oprs": [{ oprs: { frc4607: 60, frc254: 85 }, dprs: { frc4607: 25, frc254: 20 } }, '"o-etag-1"'],
      "/team/frc4607/events/2026/simple": [[
        { key: "2026mndu", start_date: "2026-03-05" },
        { key: "2026mnmi2", start_date: "2026-03-26" },
      ]],
      "/team/frc254/events/2026/simple": [[{ key: "2026mnmi2", start_date: "2026-03-26" }]],
      "/event/2026mndu/coprs": [{
        "Hub Auto Fuel Count": { frc4607: 8 },
        "Hub Teleop Fuel Count": { frc4607: 26 },
        "Hub Endgame Fuel Count": { frc4607: 4 },
        foulPoints: { frc4607: 5 },
      }],
      "/event/2026mndu/oprs": [{ oprs: { frc4607: 52 }, dprs: { frc4607: 31 } }],
    };
    const found = routes[req.url!];
    if (!found) return void res.writeHead(404).end("{}");
    json(found[0], found[1]);
  });

  const sbServer = await listen((req, res) => {
    if (req.url!.startsWith("/team_events?event=2026mnmi2")) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify([
        { team: 4607, epa: { breakdown: { auto_points: 18, teleop_points: 34, endgame_points: 22 } } },
        { team: 254, epa: { breakdown: { auto_points: 20, teleop_points: 50, endgame_points: 35 } } },
      ]));
    } else {
      res.writeHead(404).end("[]");
    }
  });

  try {
    const tba = { base: tbaServer.base, key: "test-key" };
    const statbotics = { base: sbServer.base };
    const { admin, phone } = await makeApp(db, tba, undefined, statbotics);
    const boss = await admin(), scout = await phone();
    assert.equal((await boss.call("POST", "/api/admin/event", { key: "2026mnmi2" })).status, 200);

    // Run manual analysis refresh endpoint
    const first = await boss.call<{ analysis: Awaited<ReturnType<typeof refreshAnalysis>> }>("POST", "/api/admin/analysis", {});
    assert.equal(first.status, 200);
    const analysis = (await eventAnalysis(db, "2026mnmi2"))!;
    assert.deepEqual([analysis.playedQuals, analysis.totalQuals, analysis.priorsLoaded], [1, 2, true]);

    // 4607: auto = 10 fuel + 15 auto climb = 25; endgame = 5 fuel + 20 endgame climb = 25; has prior from 2026mndu
    assert.deepEqual(analysis.teams["4607"]!.copr, { auto: 25, teleop: 30, endgame: 25 });
    assert.deepEqual(analysis.teams["4607"]!.priorCopr, { auto: 8, teleop: 26, endgame: 4 });
    assert.deepEqual(analysis.teams["4607"]!.epa, { auto: 18, teleop: 34, endgame: 22 });
    assert.deepEqual([analysis.teams["4607"]!.fouls, analysis.teams["4607"]!.priorFouls, analysis.teams["4607"]!.dpr, analysis.teams["4607"]!.priorDpr, analysis.teams["4607"]!.hasPrior], [3, 5, 25, 31, true]);

    // 254: auto = 14 + 0 = 14; endgame = 8 + 30 = 38; first event of season
    assert.deepEqual(analysis.teams["254"]!.copr, { auto: 14, teleop: 45, endgame: 38 });
    assert.equal(analysis.teams["254"]!.hasPrior, false);

    // Second refresh must NOT re-query team prior events
    askedTba.length = 0;
    await refreshAnalysis(db, tba, statbotics, "2026mnmi2");
    assert.equal(askedTba.some(u => u.includes("/team/")), false, "prior events are cached once per event");

    // GET /api/results sends analysis once and omits it when x-analysis-at matches
    const r1 = (await scout.call<NewResults>("GET", "/api/results?event=2026mnmi2&after=0")).body;
    assert.ok(r1.analysis && r1.analysis.teams["4607"]);
    const r2 = (await scout.call<NewResults>("GET", "/api/results?event=2026mnmi2&after=0", undefined, {
      "x-analysis-at": r1.analysis!.updatedAt,
    })).body;
    assert.equal(r2.analysis, undefined, "unchanged analysis is omitted to save bandwidth");
  } finally {
    await Promise.all([tbaServer.close(), sbServer.close()]);
  }
});

onBoth("parseCoprs supports generic 2027+ seasons without double-counting endgame inside teleop", async () => {
  const generic = parseCoprs({
    autoPoints: { frc1: 15, frc2: 10, frc3: 12 },
    teleopPoints: { frc1: 50, frc2: 40, frc3: 45 }, // includes endGamePoints!
    endGamePoints: { frc1: 20, frc2: 15, frc3: 10 },
    totalPoints: { frc1: 68, frc2: 52, frc3: 60 },
    foulPoints: { frc1: 3, frc2: 2, frc3: 3 },
  });
  assert.equal(generic.usesTowerClimbs, false);
  assert.deepEqual(generic.phases["1"], { auto: 15, teleop: 30, endgame: 20 });
  assert.equal(generic.fouls["1"], 3);
});

onBoth("ourTeam setting defaults to 4607, updates Bundle and Status, and validates input", async db => {
  const { admin, phone } = await makeApp(db), boss = await admin(), scout = await phone();
  assert.equal((await boss.call<Status>("GET", "/api/admin/status")).body.ourTeam, "4607");
  assert.equal((await scout.call<Bundle>("GET", "/api/bundle")).body.ourTeam, "4607");

  assert.equal((await boss.call("PUT", "/api/admin/settings", { ourTeam: "not valid!" })).status, 400);
  const updated = await boss.call<Status>("PUT", "/api/admin/settings", { ourTeam: " 254b " });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.ourTeam, "254B");
  assert.equal((await scout.call<Bundle>("GET", "/api/bundle")).body.ourTeam, "254B");
});

onBoth("P0 fix: readFix rejects invalid match keys and normalizes team numbers", async db => {
  const { admin, phone, report } = await makeApp(db), boss = await admin(), scout = await phone();
  const r = await report();
  await scout.send(r);
  const badMatch = await boss.call("PUT", "/api/admin/fixes/fix_bad_match_1", {
    id: "fix_bad_match_1", report: r.id, field: "match", value: "not a match key", was: "qm1", reason: "test",
  });
  assert.equal(badMatch.status, 400);
  const goodTeam = await boss.call("PUT", "/api/admin/fixes/fix_good_team_1", {
    id: "fix_good_team_1", report: r.id, field: "team", value: " 9980b ", was: "9971", reason: "typo",
  });
  assert.equal(goodTeam.status, 200);
  assert.equal(goodTeam.body.value, "9980B");
});
