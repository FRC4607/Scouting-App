// What the reports of an event say about its teams. It depends on the kind of an answer, never on the widget that asked for it. A widget
// only says how the words of its settings read, such as "5 is Best".
// Every number says what it stands on, and nothing here may let a robot look better or worse than what scouts have seen.
import { isEmpty, isNA, kinds, WAYS, type Given } from "./answers.ts";
import type { Design, Row } from "./api.ts";
import { questionsOf, settingsList } from "./form.ts";
import { byNumber, byPlay } from "./schedule.ts";
import { count } from "./text.ts";
import type { About, Asked, EventInfo, FormDoc, Item, PageDoc, Ranking, Team } from "./types.ts";

/** A question of any form, as result tiles pick them. */
export interface Question extends Asked {
  form: string; // id of its form
  title: string; // of its form
  about: About;
  ids: string[]; // where its answers lie: under its own id, and for a ranking under those of both alliances
}

/** What one match says about one team. However many scouts have watched it, it counts once. */
interface Told {
  match: string | null; // null in the pits
  value: Given; // of a ranking the place of this team, so a number
  text: string;
  share: number; // 0 to 1, for a bar. The best match of this team has 1
}

/** One question about one team in a few words. */
interface Sum {
  value: number | null; // to sort by; null when there is nothing to sort by
  text: string; // "4.3", or "4, 6" while there are so few that an average would only mislead
  from: string; // all there is to say about it: "Average of 8 matches, 5 is Best", or why there is nothing: "Not asked"
  /**
   * For a list of teams that has wordsAbove() above it and in each line how often the team was watched. Only what those two do not say,
   * such as "3 of 8 matches", and mostly nothing. So a long table stays quiet, and still no number hides that it stands on less.
   */
  note: string;
  basis: number; // on so many matches it stands
}

/** A team in a list that is sorted by one question. */
interface Ranked extends Sum {
  number: string;
  name: string;
  place: number; // teams that are equal have the same one. 0 when isFew, because there it would mean nothing
  share: number; // 0 to 1, for a bar
  isFew: boolean; // it stands on fewer than three matches, and so behind all others
}

interface Comment {
  team: string | null;
  match: string | null;
  text: string;
  question: string; // its words, when the form asks for more than one text
  scout: string; // empty for everybody who is not an admin
}

/* ---------- questions ---------- */

/** All of them in the order of the forms, and last in each form those it no longer asks. */
export const questionsIn = (designs: Design[]): Question[] => designs.flatMap(({ id: form, kind, asked, live }) => {
  if (kind !== "form") return [];
  const { title, about } = live.doc as FormDoc, order = questionsOf(live.doc as FormDoc).map(({ id }) => id);
  const place = (q: Asked) => (order.includes(q.id) ? order.indexOf(q.id) : order.length);
  const all = asked.toSorted((a, b) => place(a) - place(b)).map((q): Question => ({ ...q, form, title, about, ids: [q.id] }))
    .filter(({ kind }) => about !== "match" || kind === "ranking" || kind === "text"); // of a whole match, so of no team
  // A form ranks red and blue apart. For somebody who reads about a team the first red and the first blue are one question, and the second
  // ones another. What is no longer asked makes pairs of its own, or old answers would count for a question that means something else now.
  const rankings = all.filter(({ kind }) => kind === "ranking"), sideOf = ({ fixed, until }: Question) => fixed.side + (until === null);
  const nthOf = (q: Question) => rankings.filter(other => sideOf(other) === sideOf(q)).indexOf(q);
  const pairs = [...groups(rankings, q => [q.until === null, nthOf(q)].join()).values()];
  return all.flatMap(q => {
    const pair = pairs.find(those => those.includes(q));
    if (!pair) return q;
    // The only ranking of a form is called like the form. With several, each has the words of both sides, because red alone would be wrong.
    const words = pairs.length === 1 && pair.length === 2 ? title : [...new Set(pair.map(({ label }) => label))].join(" / ");
    return pair[0] === q ? { ...q, label: words, ids: pair.map(({ id }) => id) } : [];
  });
});

/** What scouts write during a match. In the pits a text is an answer like all others, such as the name of a drive train. */
const isComment = ({ kind, about }: Question) => kind === "text" && about !== "team";

/** The ids of the questions that somebody has picked for a tile, for each setting that takes questions. */
const picksOf = ({ type, set }: Item) => settingsList(type).flatMap(setting =>
  (setting.is === "question" || setting.is === "questions" ? { setting, picked: [set[setting.id] ?? []].flat() as string[] } : []));

/**
 * Questions that have a tile of their own on this screen. All others stand in the tile for everything else, so that a new one is never
 * invisible.
 */
export function shownOn({ items }: PageDoc, questions: Question[]): Set<string> {
  const picks = items.flatMap(picksOf);
  const isShown = (q: Question) => picks.some(({ setting, picked }) => {
    if (picked.length || !setting.all) return q.ids.some(id => picked.includes(id));
    return setting.kinds.includes(q.kind) && (q.kind !== "text" || isComment(q));
  });
  return new Set(questions.filter(isShown).map(({ id }) => id));
}

/** Tiles that show only what nobody is asked any more. asked: ids of the questions of all forms that are on the phones. */
export const tilesWithout = ({ items }: PageDoc, asked: ReadonlySet<string>): Item[] =>
  items.filter(item => picksOf(item).some(({ picked }) => picked.length > 0 && !picked.some(id => asked.has(id))));

/* ---------- small helpers ---------- */

export function groups<K, T>(all: T[], keyOf: (one: T) => K): Map<K, T[]> { // Map.groupBy is too new for older iPads
  const out = new Map<K, T[]>();
  for (const one of all) if (out.has(keyOf(one))) out.get(keyOf(one))!.push(one); else out.set(keyOf(one), [one]);
  return out;
}
const matches = (n: number) => count(n, "match", "matches");
/** "1st", "12th", "23rd" */
const nth = (n: number) => n + ((n % 100 > 10 && n % 100 < 14 ? "" : ["", "st", "nd", "rd"][n % 10]) || "th");
const listed = (...parts: (string | number | false)[]) => parts.filter(Boolean).join(", ");
const exact = (x: number) => (Number.isFinite(x * 100) ? String(Math.round(x * 100) / 100) : String(x)); // "4", "4.5"
const isPlayed = (row: Row) => row.outcome === "played";
const matchesIn = (all: { row: Row }[]) => new Set(all.map(({ row }) => row.match));
const isReal = (row: Row) => !row.match?.startsWith("p");
/** The newest first, by the clock of the server. The number of a report also goes up when somebody corrects it, so that comes second. */
const byTime = (a: Row, b: Row) => b.savedAt.localeCompare(a.savedAt) || b.number - a.number;
/** How long a bar is. In a ranking 1 is best, and the last place still has a bar. Below 0 there is none. */
const shareOf = (q: Question, value: Given, most: number) =>
  (q.kind === "ranking" ? (4 - (value as number)) / 3 : most > 0 ? Math.max(0, Number(value)) / most : 0);

/* ---------- in words ---------- */

const FEW = 3, EARLY = 6; // matches. Below the first number an average would mislead, and below the second one it says "only"
/** The line in a list of teams before those whose number stands on too little. The team itself may have been watched often. */
export const FEWER = "Fewer than " + FEW + " matches with an answer";

/** Which end is the good one, when the number alone does not tell. The settings of a widget know how their words read. */
export function scaleOf({ kind, type, words, fixed }: Question): string {
  if (kind === "ranking") return "1 is best";
  const set = { ...fixed, ...words };
  return settingsList(type).flatMap(({ id, says }) => (says && set[id] ? says(set[id], set) : [])).at(-1) ?? "";
}
/** In a ranking 1 is best, so there the highest place is the lowest number. */
const PLACES: Record<string, [way: string, word: string]> = { Highest: ["Lowest", "Best"], Lowest: ["Highest", "Worst"] };
/** How a tile counts, and the word for it. A newer app may know more ways than this one. */
const wayOf = ({ kind }: Question, how: string): [way: string, word: string] =>
  (kind === "ranking" && PLACES[how]) || (how in WAYS ? [how, how] : ["Average", "Average"]);

/** In a tile that has no question to show. Only the editor draws such a tile, a result screen leaves it out. */
export const NO_QUESTION = "Pick a question.";

/** Above a list of teams about one question: what holds for all of them, so that no line has to repeat it. */
export function wordsAbove(q: Question, how = ""): string {
  const isCounted = q.kind === "number" || q.kind === "ranking", [, word] = wayOf(q, how);
  // While there are only one or two matches their numbers stand there as they are. "Per match" is true for them and for an average.
  const what = q.about === "team" ? q.title : isCounted && (word === "Average" ? "Per match" : word);
  return listed(what, scaleOf(q), q.until !== null && "no longer asked");
}

/** What a number says, before the words about its scale and about the question. */
type Said = Omit<Sum, "basis">;
const nothing = (why: string): Said => ({ value: null, text: "–", from: why, note: why });

/**
 * all is in the order of the matches and never empty. asked: in so many matches somebody was asked, also when the answer is missing.
 * seen: in so many matches somebody has watched the team play.
 */
function inWords(q: Question, all: Told[], how: string, asked: number, seen: number): Said {
  const n = all.length, last = all.at(-1)!, on = (n < asked ? n + " of " : "") + matches(asked), isOne = q.about === "team";
  const from = isOne ? "From the pits" : on, soFar = n === asked && n < EARLY && q.until === null ? " so far" : "";
  const note = isOne || (n === asked && n === seen) ? "" : on;
  if (q.kind === "text") return { value: null, text: last.text, from: isOne ? from : "The last of " + n, note };
  if (q.kind === "photos") return { value: null, text: count(all.flatMap(({ value }) => value as string[]).length, "photo"), from, note };
  if (q.kind === "choice") return choiceInWords(q, all, from, asked);
  if (q.kind === "yesno") {
    const yes = all.filter(({ value }) => value).length, gap = n < asked ? "No answer in " + (asked - n) : "";
    if (isOne) return { value: yes, text: last.text, from, note };
    // Many scouts only tap Yes. So an answer that is missing must not make the rest look like 100 percent.
    const words = (asked === 1 ? "match" : "matches") + soFar; // they go on after "1 of 4"
    return { value: yes / asked, text: yes + " of " + asked, from: listed(words, gap.toLowerCase()), note: gap };
  }
  const numbers = all.map(({ value }) => value as number), [way, word] = wayOf(q, how), result = WAYS[way]!(numbers), { unit } = q.words;
  const isExact = isOne || way === "Highest" || way === "Lowest";
  const text = isExact ? exact(result) : n < FEW ? numbers.map(exact).join(", ") : result.toFixed(1).replace("-0.0", "0.0");
  const isNamed = !isOne && (isExact || n >= FEW); // else the numbers stand there as they are
  const named = word + (n < asked ? ", from " : " of ") + (n < EARLY ? "only " : "") + on + soFar;
  // Rounded far behind the point. Else 0.1, 0.1 and 0.4 make more than 0.4, 0.1 and 0.1, and two equal teams would not share their place.
  const value = Number.isFinite(result * 1e9) ? Math.round(result * 1e9) / 1e9 : result;
  return { value, text: unit ? text + " " + unit : text, from: isNamed ? named : from, note };
}

/** "Level 3" and "5 of 8 matches". Several when they were picked equally often. It sorts by the place in the list of options. */
function choiceInWords(q: Question, all: Told[], from: string, asked: number): Said {
  const picked = all.flatMap(({ value }) => value as string | string[]);
  const places = picked.map(id => q.options.findIndex(option => option.id === id));
  const value = q.options.length ? places.reduce((a, b) => a + b, 0) / places.length : null;
  if (q.about === "team") return { value, text: all[0]!.text, from, note: "" };
  const often = groups(picked, id => id), most = Math.max(...[...often.values()].map(those => those.length));
  const top = [...often].filter(([, those]) => those.length === most).map(([id]) => kinds.choice.show(id, q));
  const share = most + " of " + matches(asked);
  return { value, text: top.join(", "), from: share, note: share };
}

/* ---------- all of it ---------- */

export type Results = ReturnType<typeof resultsFrom>;

/** One report that was asked about a team, and what it says. */
interface Reported {
  row: Row;
  value: Given | null;
  isOut?: boolean; // in a ranking: it could not play on
}

/** rows are the reports that count, and all the questions of all forms. */
export function resultsFrom(rows: Row[], all: Question[], event: EventInfo | null) {
  // A question that is no longer asked is only of interest when somebody has answered it at this event.
  const answered = new Set(rows.flatMap(({ answers }) => Object.keys(answers)));
  const questions = all.filter(({ until, ids }) => until === null || ids.some(id => answered.has(id)));
  const byId = new Map(questions.flatMap(q => q.ids.map(id => [id, q] as const)));
  const byTeam = groups(rows, row => row.team), byForm = groups(rows, row => row.form);
  const names = new Map(event?.teams.map(({ number, name }) => [number, name]));

  /** Reports that were asked about this team, with the answer. A ranking has the team in its answer, all others in the report itself. */
  function answersOn(team: string, q: Question): Reported[] {
    if (q.kind !== "ranking") {
      const those = (byTeam.get(team) ?? []).filter(row => row.form === q.form && Object.hasOwn(row.answers, q.id) && isPlayed(row));
      return those.map(row => ({ row, value: row.answers[q.id]! }));
    }
    return (byForm.get(q.form) ?? []).flatMap(row => q.ids.flatMap(id => {
      const table = row.answers[id] as Ranking | undefined;
      const place = table && Object.hasOwn(table, team) ? table[team] : undefined;
      return place ? [{ row, value: place.place, isOut: place.out }] : [];
    }));
  }

  /** What these reports say, in the order the matches were played. */
  function tell(reports: Reported[], q: Question): Told[] {
    const given = reports.filter(({ value }) => !isEmpty(value) && !isNA(value!, q.kind)) as { row: Row; value: Given }[];
    const kind = q.kind === "ranking" ? "number" : q.kind, { join } = kinds[kind];
    const show = (value: Given) => (kind === "number" ? exact(value as number) : kinds[kind].show(value, q));
    if (q.about === "team") { // somebody has looked again in the pits, so the newest answer counts. Of photos all do
      const newest = given.toSorted((a, b) => byTime(a.row, b.row)).map(({ value }) => value);
      const value = q.kind === "photos" ? join(newest) : newest[0]!;
      return newest.length ? [{ match: null, value, text: show(value), share: 1 }] : [];
    }
    const joined = [...groups(given, ({ row }) => row.match)]
      .map(([match, those]) => ({ match, value: join(those.map(({ value }) => value)) }));
    const most = Math.max(...joined.map(({ value }) => Number(value) || 0));
    return joined.sort((a, b) => byPlay(a.match, b.match))
      .map(({ match, value }) => ({ match, value, text: show(value), share: shareOf(q, value, most) }));
  }

  /** With the practice matches. */
  const told = (team: string, q: Question): Told[] => tell(answersOn(team, q), q);

  /** Nobody was asked, the extra button, or left empty: these must never look the same. */
  function whyNone(team: string, q: Question, asked: Reported[]): string {
    const extra = matchesIn(asked.filter(({ value }) => value !== null && isNA(value, q.kind))).size;
    const share = q.about === "team" ? "" : " in " + extra + " of " + matches(matchesIn(asked).size);
    if (extra) return (q.extra || "No answer possible") + share;
    if (asked.length) return "No answer";
    const reports = (q.about === "team" ? byTeam.get(team) ?? [] : fromMatches(team)).filter(row => row.form === q.form);
    if (!reports.length) return "No report yet";
    return reports.some(isPlayed) ? "Not asked" : "Did not play in " + matches(new Set(reports.map(row => row.match)).size);
  }

  const sums = new Map<string, Sum>();
  function sum(team: string, q: Question, how = "Average"): Sum {
    const key = team + "\0" + q.id + "\0" + how, cached = sums.get(key);
    if (cached) return cached;
    const its = answersOn(team, q), watched = fromMatches(team), isOnlyPractice = ![...watched, ...its.map(({ row }) => row)].some(isReal);
    const reports = its.filter(({ row }) => isOnlyPractice || isReal(row)), those = tell(reports, q), asked = matchesIn(reports).size;
    const seen = new Set(watched.filter(isPlayed).map(row => row.match)).size;
    const { value, text, from, note } = those.length ? inWords(q, those, how, asked, seen) : nothing(whyNone(team, q, reports));
    const out = matchesIn(reports.filter(({ isOut }) => isOut)).size, stopped = out && "could not play on in " + out;
    const scale = those.length && scaleOf(q), old = q.until !== null && "no longer asked";
    const isSaid = !those.length && !seen && q.about !== "team"; // the line of a list begins with "Not watched yet"
    const result: Sum = {
      value, text, from: listed(from, scale, stopped, old), note: isSaid ? "" : listed(note, stopped),
      basis: q.kind === "yesno" ? asked : those.length,
    };
    sums.set(key, result);
    return result;
  }

  /**
   * What was reported about this team in its matches, also that it did not turn up. Robots only try things in practice matches, so those no
   * longer count as soon as there is a real one.
   */
  function fromMatches(team: string): Row[] {
    const all = (byTeam.get(team) ?? []).filter(row => row.match !== null), real = all.filter(isReal);
    return real.length ? real : all;
  }

  /** The matches in which somebody has watched this team, and those it did not turn up for. */
  function watched(team: string): { played: string[]; missed: string[]; text: string } {
    const reports = fromMatches(team);
    const keys = (those: Row[]) => [...new Set(those.map(row => row.match!))].sort(byPlay), played = keys(reports.filter(isPlayed));
    const missed = keys(reports.filter(row => !isPlayed(row))).filter(match => !played.includes(match)); // two scouts may disagree
    if (played.length) return { played, missed, text: listed(matches(played.length), missed.length && "did not play in " + missed.length) };
    return { played, missed, text: missed.length ? "Did not play in " + matches(missed.length) : "Not watched yet" };
  }

  /** All teams of the event, also those that only play in the schedule, and whoever was reported or ranked all the same. By number. */
  const planned = event?.matches.flatMap(({ red, blue }) => [...red, ...blue]) ?? [];
  const ranks = questions.filter(({ kind }) => kind === "ranking").flatMap(({ ids }) => ids);
  const reported = rows.flatMap(({ team, answers }) => [team ?? [], ...ranks.map(id => Object.keys(answers[id] ?? {}))].flat());
  const teams: Team[] = [...new Set([...names.keys(), ...planned, ...reported])]
    .map(number => ({ number, name: names.get(number) ?? "" })).sort(byNumber);

  /**
   * Best first, or last when it is turned round. Behind them those with few matches: one good match must not lead the list.
   * A team without an answer is not in it.
   */
  const rankings = new Map<string, Ranked[]>();
  function ranked(q: Question, how?: string, isTurned = false): Ranked[] {
    const key = q.id + "\0" + (how ?? "") + "\0" + (isTurned ? "1" : "0"), cached = rankings.get(key);
    if (cached) return cached;
    const up = isTurned === (q.kind === "ranking") ? -1 : 1; // there 1 is best
    const all = teams.map(team => ({ ...team, ...sum(team.number, q, how) })).filter(({ value }) => value !== null);
    const most = q.kind === "yesno" ? 1 : Math.max(...all.map(({ value }) => value!));
    const sorted = all.map(team => ({ ...team, share: shareOf(q, team.value!, most), isFew: q.about !== "team" && team.basis < FEW }))
      .sort((a, b) => Number(a.isFew) - Number(b.isFew) || up * (a.value! - b.value!) || b.basis - a.basis);
    const out = sorted.map(team => ({ ...team, place: team.isFew ? 0 : sorted.findIndex(({ value }) => value === team.value) + 1 }));
    rankings.set(key, out);
    return out;
  }

  /** "12th highest of 36", in a ranking "3rd of 36". Empty where it would mean nothing: after few matches, for a yes or no or a choice. */
  function place(team: string, q: Question, how?: string): string {
    if (q.kind !== "number" && q.kind !== "ranking") return "";
    const all = ranked(q, how).filter(({ isFew }) => !isFew), its = all.find(({ number }) => number === team)?.place;
    if (!its || all.length < 2) return "";
    if (q.kind === "ranking") return nth(its) + " of " + all.length;
    return (its === 1 ? "the" : nth(its)) + " highest of " + all.length;
  }

  return {
    event, rows, questions, teams, told, sum, watched, ranked, place,
    question: (id: unknown): Question | undefined => byId.get(id as string),

    /** What scouts have written: about one team with the last match first, or about all teams with what was saved last first. */
    comments(team: string | null, only?: Question): Comment[] {
      const texts = only ? [only] : questions.filter(isComment), isOneOfMany = new Set(texts.map(({ form }) => form)).size < texts.length;
      const those = team === null ? rows : byTeam.get(team) ?? [];
      const written = ({ answers, team, match, scout, form }: Row) => texts.filter(q => q.form === form && !isEmpty(answers[q.id]))
        .map(({ id, label }) => ({ team, match, scout, text: answers[id] as string, question: isOneOfMany ? label : "" }));
      return those.toSorted((a, b) => (team === null ? 0 : byPlay(b.match, a.match)) || byTime(a, b)).flatMap(written);
    },
  };
}
