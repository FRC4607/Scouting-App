// The teams and the schedule of an event as text that people type or paste, one thing in each line:
// "9980 Bolt Brigade" for a team and "Q14 Fri 9:30 AM 9971 9972 9973 9974 9975 9976" for a match.
// Nothing is guessed: a line that is not clear comes back with a sentence that says what to change.
import { matchName } from "../../../shared/schedule.ts";
import { count } from "../../../shared/text.ts";
import type { EventInfo, Match, Team } from "../../../shared/types.ts";
import { clockOf, dateOf, dayOf } from "../../common/times.ts";
import { keyOf } from "../../common/typed.ts";

/* ---------- line by line ---------- */

/** Something about one line that a person should look at. */
export interface Doubt {
  line: number; // 1 for the first
  says: string; // how that line begins, because nobody likes to count lines
  why: string;
  stops: boolean; // it could not be read; otherwise it was read and only looks odd
}
interface Read<T> {
  found: T[];
  doubts: Doubt[];
}

const LONGEST_LINE = 24; // letters of it in such a sentence

class Unreadable extends Error {}
/** Ends the reading of one line. The words follow after the line itself: "Q4 9971" has 1 team and needs 6. */
function fail(why: string): never {
  throw new Unreadable(why);
}

/** note is for a line that was read and only looks odd. null leaves a line out that holds nothing. */
function readLines<T>(text: string, readLine: (line: string, note: (why: string) => void) => T | null): Read<T> {
  const found: T[] = [], doubts: Doubt[] = [];
  for (const [n, raw] of text.split(/\r\n?|\n/).entries()) {
    const line = raw.trim(), says = line.length > LONGEST_LINE ? line.slice(0, LONGEST_LINE).trimEnd() + "…" : line;
    const doubt = (why: string, stops: boolean) => doubts.push({ line: n + 1, says, why, stops });
    if (!line) continue;
    try {
      const one = readLine(line, why => doubt(why, false));
      if (one) found.push(one);
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      doubt(e.message, true);
    }
  }
  return { found, doubts };
}

/* ---------- teams ---------- */

const TEAM = /^\d{1,5}[a-z]{0,2}$/i; // off-season robots are called 9980B
const LONGEST_NAME = 100; // letters the server takes

export const teamsText = (teams: Team[]): string => teams.map(team => (team.number + " " + team.name).trim()).join("\n");

/** Also with commas or tabs, as spreadsheets copy it. A line with the names of the columns is left out. */
export function readTeams(text: string): Read<Team> {
  const seen = new Set<string>();
  return readLines(text, line => {
    if (!/\d/.test(line) && /\b(teams?|numbers?|names?|nicknames?)\b/i.test(line)) return null;
    const [, first = "", after = ""] = /^(?:team\s+)?(?:frc)?([^\s,;:]+)[\s,;:]*(.*)$/i.exec(line) ?? [];
    const number = first.replaceAll('"', "").toUpperCase();
    if (!TEAM.test(number)) return fail("does not begin with a team number, such as 9980 or 9980B");
    if (seen.has(number)) return fail("has a team that is there already: " + number);
    seen.add(number);
    const name = after.split("\t")[0]!.replace(/^[-–]\s+/, "").replace(/^"(.*)"$/, "$1");
    return { number, name: name.trim().slice(0, LONGEST_NAME) };
  });
}

/* ---------- a match: its name ---------- */

const MOST_MATCHES = 400; // a higher number is a team

/** Takes the name from the front: "Q14", "Practice match 3", "SF3-2", "Final 2" or "2027ilch_qm14". Gives the key and the words after it. */
function takeName(words: string[]): { key: string; rest: string[] } {
  const line = words.join(" ").replace(/^\d{4}[a-z]\w*_/i, "");
  const [all = "", word = "", digits = "", game] = /^([a-z]*?)s?\s?(?:match\s)?(\d+)(?:(?:-|m)(\d+))?(?=\s|$)/i.exec(line) ?? [];
  const number = Number(digits), key = number <= MOST_MATCHES ? keyOf(word, number, game ? Number(game) : null) : null;
  if (!key) return fail("does not begin with a match, such as Q14, SF3 or F2");
  return { key, rest: line.slice(all.length).split(" ").filter(Boolean) };
}

/* ---------- a match: its day and time ---------- */

type Days = Pick<EventInfo, "starts" | "ends">;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekdayOf = (day: string) => WEEKDAYS[dateOf(day).getDay()]!;
const after = (day: string, by: number) => dayOf(dateOf(day, (by * 24 + 12) * 60)); // looks at noon, because a day can have 23 hours

/** The days of an event, then the one before and the one after, because an evening can last longer than planned. */
function daysOf({ starts, ends }: Days): string[] {
  const days = [starts];
  while (days.at(-1)! < ends && days.length < 400) days.push(after(days.at(-1)!, 1));
  return [...days, after(starts, -1), after(days.at(-1)!, 1)];
}

const WEEKDAY = /^(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?$/i, DATE = /^(\d{1,2})\/(\d{1,2})(\/\d{2,4})?$/, WHOLE_DATE = /^\d{4}-\d\d-\d\d$/;
const isDay = (word: string) => WEEKDAY.test(word) || DATE.test(word) || WHOLE_DATE.test(word);

/** "Friday" and "3/14" are days of the event. A whole date such as "2027-03-14" is clear in any case. */
function dayFrom(word: string, days: string[]): string {
  if (WHOLE_DATE.test(word)) return dayOf(dateOf(word)) === word ? word : fail("names a day that does not exist: " + word);
  const [, month = "", date = ""] = DATE.exec(word) ?? [], end = "-" + month.padStart(2, "0") + "-" + date.padStart(2, "0");
  const isMeant = (day: string) => (month ? day.endsWith(end) : weekdayOf(day).toLowerCase() === word.slice(0, 3).toLowerCase());
  return days.find(isMeant) ?? fail("names a day that is not part of the event: " + word);
}

const CLOCK = /^(\d{1,2}):(\d\d)(?::\d\d)?([ap]m)?$/i, HALF = /^[ap]\.?m\.?$/i;

/** Minutes since midnight. next is the word after the time. Nobody plays at night, so 1:10 without AM or PM is in the afternoon. */
function minutesOf(clock: string, next = ""): number {
  const [, digits, minutes, attached] = CLOCK.exec(clock)!, hour = Number(digits);
  const half = attached ?? (HALF.test(next) ? next : null);
  const exists = Number(minutes) <= 59 && (half ? hour >= 1 && hour <= 12 : hour <= 23);
  if (!exists) return fail("has a time that does not exist: " + clock);
  const isAfternoon = half ? /^p/i.test(half) : hour >= 1 && hour <= 6;
  return (half || isAfternoon ? (hour % 12) + (isAfternoon ? 12 : 0) : hour) * 60 + Number(minutes);
}

/* ---------- a match: its robots ---------- */

/** Six robots, or any number with "vs" between the alliances. None at all while nobody knows who gets into the finals. */
function readAlliances(words: string[]): [first: string[], second: string[]] {
  const cut = words.findIndex(word => /^vs?\.?$/i.test(word));
  const teams = words.filter((_, n) => n !== cut).map(word => word.replace(/^frc|\*$/gi, "").toUpperCase()); // a star marks a surrogate
  const odd = teams.find(team => !TEAM.test(team)), twice = teams.find((team, n) => teams.indexOf(team) < n);
  if (odd) return fail("has something that is not a team number: " + odd);
  if (twice) return fail("has team " + twice + " twice");
  if (cut < 0 && teams.length && teams.length !== 6) return fail("has " + count(teams.length, "team") + " and needs 6");
  const middle = cut < 0 ? 3 : cut;
  if (Math.max(middle, teams.length - middle) > 4) return fail("has more than 4 teams on one side");
  return [teams.slice(0, middle), teams.slice(middle)];
}

/* ---------- a match: its line ---------- */

/** What a line says about the day and the time, and all of its other words. */
function partsOf(line: string) {
  const words = line.replace(/["|,;]/g, " ").replace(/[–—]/g, "-").split(/\s+/).filter(Boolean), at = words.findIndex(word => CLOCK.test(word));
  return {
    day: words.find(isDay),
    minutes: at < 0 ? null : minutesOf(words[at]!, words[at + 1]),
    rest: words.filter((word, n) => n !== at && !isDay(word) && !HALF.test(word) && word !== "-"), // "Fri 3/20 - 8:52 AM"
  };
}

const MONTH = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?$/i;
/** "March 14, 2027", what is left of a line above the matches of that day. */
const isDate = (words: string[]) => words.every(word => MONTH.test(word) || /^(\d{1,2}(st|nd|rd|th)?|20\d\d)$/.test(word));

/**
 * Names of columns, such as "Match Time Red 1 Red 2 Red 3 Blue 1 Blue 2 Blue 3". Printed schedules often begin with blue.
 * The page of the official event site ends with "Red Final Blue Final", and a score can look like a team.
 */
function readColumns(line: string): { blueFirst: boolean; hasScores: boolean } | null {
  const red = line.search(/\bred\b/i), blue = line.search(/\bblue\b/i), numbers = line.match(/\d+/g) ?? [];
  const isNames = red >= 0 && blue >= 0 && numbers.every(number => Number(number) <= 3);
  return isNames ? { blueFirst: blue < red, hasScores: /\b(final|score)\b/i.test(line) } : null;
}

/* ---------- the whole schedule ---------- */

interface ReadSchedule extends Read<Match> {
  blueFirst: boolean | null; // what a line with the names of the columns says; null when there is none
}

/** A day counts for the lines below it, too. blueFirst is for lists that begin with the blue robots and have no names of columns. */
export function readMatches(text: string, event: Days & Pick<EventInfo, "teams">, blueFirst = false): ReadSchedule {
  const days = daysOf(event), known = new Set(event.teams.map(team => team.number)), seen = new Set<string>();
  const above = { day: event.starts, time: 0, blueFirst: null as boolean | null, hasScores: false }; // what the lines above have said

  const read = readLines(text, (line, note): Match | null => {
    const columns = readColumns(line);
    if (columns) {
      above.blueFirst ??= columns.blueFirst;
      above.hasScores ||= columns.hasScores;
      return null;
    }
    const { day, minutes, rest } = partsOf(line);
    if (day) Object.assign(above, { day: dayFrom(day, days), time: 0 });
    if (!/\d/.test(rest.join()) || (day && minutes === null && isDate(rest))) return null; // "Lunch 12:00 PM", or a day above its matches

    const { key, rest: teams } = takeName(rest), [first, second] = readAlliances(above.hasScores ? teams.slice(0, 6) : teams);
    const time = minutes === null ? null : dateOf(above.day, minutes).getTime() / 1000;
    if (time !== null && time < above.time) return fail("is earlier than the match above it. Write the day in front of the time, such as Sat");
    if (seen.has(key)) return fail("has a match that is there already: " + matchName(key));
    seen.add(key);
    above.time = time ?? above.time;
    if (time !== null && !days.includes(above.day)) note("is on a day that is not part of the event: " + above.day);
    if (first.length !== second.length) note("has " + count(first.length, "robot") + " against " + second.length);
    const strangers = [...first, ...second].filter(team => known.size && !known.has(team));
    if (strangers.length) note("has a team that is not in the list of teams: " + strangers.join(", "));
    const isTurned = above.blueFirst ?? blueFirst;
    return { key, time, red: isTurned ? second : first, blue: isTurned ? first : second };
  });
  return { ...read, blueFirst: above.blueFirst };
}

/** The same schedule as text. readMatches gets exactly these matches out of it, with their times to the minute. */
export function matchesText(event: Days & Pick<EventInfo, "matches">): string {
  const days = daysOf(event), isClear = (day: string) => days.find(one => weekdayOf(one) === weekdayOf(day)) === day;
  let day = event.starts === event.ends ? event.starts : "", last = 0;
  return event.matches.map(({ key, time, red, blue }) => {
    const words = [matchName(key, true)];
    if (time !== null) {
      const date = new Date(time * 1000), today = dayOf(date);
      if (today !== day || time < last) words.push(isClear(today) ? weekdayOf(today) : today);
      words.push(clockOf(date));
      [day, last] = [today, time];
    }
    if (red.length || blue.length) words.push(...red, "vs", ...blue);
    return words.join(" ");
  }).join("\n");
}
