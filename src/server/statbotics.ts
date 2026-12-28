// Best-effort Statbotics API v3 fetcher for team EPA breakdowns (auto, teleop, endgame).
// Statbotics needs no API key; failures never block event loading or scouting.
import { isObject } from "../shared/text.ts";
import type { PhasePoints } from "../shared/types.ts";

export const STATBOTICS = "https://api.statbotics.io/v3";

export interface Statbotics {
  base: string; // another address in tests
}

const finite = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** Fetches per-team auto, teleop and endgame EPA points for an event. Returns null when unreachable or empty. */
export async function fetchEventEpa(
  sb: Statbotics,
  eventKey: string,
  signal?: AbortSignal,
): Promise<Record<string, PhasePoints> | null> {
  if (!sb.base) return null;
  const out: Record<string, PhasePoints> = {};
  const limit = 100;
  for (let page = 0; page < 5; page++) {
    if (signal?.aborted) return null;
    const timeout = AbortSignal.timeout(15_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const url = `${sb.base}/team_events?event=${encodeURIComponent(eventKey)}&limit=${limit}&offset=${page * limit}`;
    const res = await fetch(url, { signal: combined }).catch(() => null);
    if (!res?.ok) return Object.keys(out).length ? out : null;
    const rows: unknown = await res.json().catch(() => null);
    if (!Array.isArray(rows)) return Object.keys(out).length ? out : null;
    for (const row of rows) {
      if (!isObject(row)) continue;
      const team = typeof row.team === "number" || typeof row.team === "string" ? String(row.team).trim() : "";
      if (!team) continue;
      const epa = isObject(row.epa) ? row.epa : null;
      const breakdown = epa && isObject(epa.breakdown) ? epa.breakdown : null;
      if (!breakdown) continue;
      const auto = finite(breakdown.auto_points), teleop = finite(breakdown.teleop_points), endgame = finite(breakdown.endgame_points);
      if (auto === null && teleop === null && endgame === null) continue;
      out[team] = { auto: auto ?? 0, teleop: teleop ?? 0, endgame: endgame ?? 0 };
    }
    if (rows.length < limit) break;
  }
  return Object.keys(out).length ? out : null;
}
