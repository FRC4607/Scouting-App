// Made-up reports. Development starts with some, and the editor shows them on a result screen while there are no real ones.
import { widgets } from "../widgets/index.ts";
import type { Design, Row } from "./api.ts";
import { complete, questionsOf, startAnswers } from "./form.ts";
import { SEATS, teamIn } from "./schedule.ts";
import { NA, type Answer, type Answers, type EventAnalysis, type EventInfo, type FormDoc, type Item, type Match, type Seat, type TeamMetrics } from "./types.ts";

export const SCOUTS: Record<Seat, string> = { red1: "Jonah", red2: "Avery", red3: "Priya", blue1: "Mia", blue2: "Theo", blue3: "Sam" };
const COMMENTS = [
  "Fast cycles, clean driving", "Jammed once, cleared it", "Plays strong defense", "Slow to line up", "Great in auto", "Smooth all match",
];

/** Looks random and is the same every time. null: nothing can be made up here, such as a photo. item has all of its settings. */
function madeUpAnswer(item: Item, mix: number, match?: Match): Answer {
  if (item.type === "counter") return mix % 9;
  if (item.type === "yesno") return mix % 11 === 0;
  if (item.type === "rating") return item.set.extra && mix % 6 === 0 ? NA : (mix % 5) + 1;
  if (item.type === "text") return COMMENTS[mix % COMMENTS.length]!;
  if (item.type === "number") return 10 + (mix % 20);
  if (item.type === "choice") {
    const { id } = item.options![mix % item.options!.length]!;
    return item.set.many ? [id] : id;
  }
  if (item.type === "ranking" && match) {
    const teams = match[item.set.side as "red" | "blue"];
    return Object.fromEntries(teams.map((team, n) => [team, { place: (((mix + n) % 3) + 1) as 1 | 2 | 3 }]));
  }
  const { kind, sample } = widgets.get(item.type)!;
  return kind === "photos" || kind === "ranking" ? null : sample!(item); // a new widget needs no line here
}

/** What a scout could have answered. Every number for mix gives other answers. */
export function madeUpAnswers(doc: FormDoc, mix: number, match?: Match): Answers {
  const answers = startAnswers(doc);
  const items = questionsOf(doc).map(complete);
  for (const [n, item] of items.entries()) answers[item.id] = madeUpAnswer(item, mix + n * 3, match) ?? answers[item.id]!;
  return answers;
}

const MATCHES = 8;
/** A match for an event that has none yet. */
export const PLAN: Match = { key: "qm1", time: null, red: ["9971", "9972", "9973"], blue: ["9974", "9975", "9976"] };

/** Enough to see what a result screen will look like: eight matches, and every team in the pits. */
export function madeUpRows(designs: Design[], event: EventInfo | null): Row[] {
  const rows: Row[] = [], isPlanned = event && event.matches.length >= MATCHES;
  const matches = isPlanned ? event.matches.slice(0, MATCHES) : Array.from({ length: MATCHES }, (_, n) => ({ ...PLAN, key: "qm" + (n + 1) }));
  for (const { id: form, kind, live } of designs) {
    if (kind !== "form") continue;
    const doc = live.doc as FormDoc, add = (match: Match | null, team: string | null, seat: Seat | null, mix: number) => rows.push({
      id: "r" + rows.length, number: rows.length + 1, counted: true, form, match: match?.key ?? null, team, seat,
      scout: SCOUTS[seat ?? "red2"], outcome: "played", answers: madeUpAnswers(doc, mix, match ?? undefined), savedAt: "",
    });
    if (doc.about === "team") [...new Set(matches.flatMap(({ red, blue }) => [...red, ...blue]))].forEach((team, n) => add(null, team, null, n * 7));
    if (doc.about === "match") matches.forEach((match, n) => add(match, null, null, n * 7));
    if (doc.about === "robot") matches.forEach((match, n) => SEATS.forEach((seat, s) => add(match, teamIn(match, seat), seat, n * 7 + s * 5)));
  }
  return rows;
}

/** Deterministic realistic TBA + Statbotics external analysis for demo mode and visual editor previews. */
export function madeUpAnalysis(event: EventInfo | null, playedQuals = MATCHES): EventAnalysis {
  const numbers = event?.teams.length ? event.teams.map(t => t.number) : [...PLAN.red, ...PLAN.blue];
  const totalQuals = event?.matches.filter(m => /^qm\d+$/.test(m.key)).length || 27;
  const teams: Record<string, TeamMetrics> = {};
  for (const [n, num] of numbers.entries()) {
    const seed = (n * 17 + 5) % 18;
    const auto = +(8 + seed * 1.4).toFixed(1);
    const teleop = +(20 + ((n * 11 + 3) % 18) * 2.8).toFixed(1);
    const endgame = +(6 + ((n * 7 + 2) % 9) * 2.5).toFixed(1);
    const hasPrior = n % 5 !== 4; // ~20% first-event teams so the 1st-event badge is demonstrated
    const shift = ((n % 5) - 2) * 1.3;
    teams[num] = {
      copr: { auto: +(auto + shift).toFixed(1), teleop: +(teleop - shift).toFixed(1), endgame: +(endgame + shift * 0.5).toFixed(1) },
      epa: { auto: +(auto * 0.96).toFixed(1), teleop: +(teleop * 1.03).toFixed(1), endgame: +(endgame * 0.98).toFixed(1) },
      ...(hasPrior && {
        priorCopr: { auto: +(auto * 0.92).toFixed(1), teleop: +(teleop * 0.95).toFixed(1), endgame: +(endgame * 0.9).toFixed(1) },
        priorFouls: +(3 + ((n * 5) % 9) * 0.8).toFixed(1),
        priorDpr: +(22 + ((n * 13) % 15) * 1.9).toFixed(1),
      }),
      fouls: +(2.5 + ((n * 7 + 1) % 10) * 0.9).toFixed(1),
      dpr: +(20 + ((n * 11 + 4) % 16) * 2.1).toFixed(1),
      opr: +(auto + teleop + endgame).toFixed(1),
      hasPrior,
    };
  }
  return {
    playedQuals: Math.min(playedQuals, totalQuals),
    totalQuals,
    priorsLoaded: true,
    teams,
    updatedAt: new Date().toISOString(),
  };
}
