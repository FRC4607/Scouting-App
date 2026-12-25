// The made-up event of morning.test.ts as an admin types it on the Setup screen, and what the scouts have entered, kept beside the app.
// In the evening every table has to say exactly this.
import type { Page } from "playwright-core";
import { SEATS, sideOf } from "../../src/shared/schedule.ts";
import type { Seat } from "../../src/shared/types.ts";
import { press } from "./screens/scout.ts";

/* ---------- the event: twelve teams, six matches and six scouts ---------- */

export const EVENT = "Dunes Scrimmage";
export const SCOUTS: Record<Seat, string> = { red1: "Jonah", red2: "Avery", red3: "Priya", blue1: "Mia", blue2: "Theo", blue3: "Noa" };

const TEAMS = [
  "9971 Gear Grinders", "9972 Iron Moose", "9973 Voltage Vikings", "9974 Prairie Bots", "9975 Torque Theory", "9976 North Star",
  "9977 Copper Foxes", "9978 Static Shock", "9979 Lake Effect", "9980 Bolt Brigade", "9981 Red Pine", "9982 Loon Logic",
];
/** The robots of every match, red ones first. */
const LINEUPS = [
  "9971 9972 9973 9974 9975 9976", "9977 9978 9979 9980 9981 9982", "9973 9975 9971 9976 9972 9974",
  "9982 9980 9978 9981 9979 9977", "9972 9981 9975 9978 9973 9980", "9979 9974 9982 9971 9977 9976",
];
export const MATCHES = LINEUPS.length;
export const teamAt = (match: number, seat: Seat): string => LINEUPS[match - 1]!.split(" ")[SEATS.indexOf(seat)]!;

/* What the admin types. */
export const teamsText = TEAMS.join("\n");
export const scheduleText = LINEUPS.map((robots, n) => "Q" + (n + 1) + " 9:" + n + "0 AM " + robots).join("\n");
/** Tomorrow, so that no match is over whenever this test runs. */
export function firstDay(): string {
  const day = new Date(Date.now() + 24 * 60 * 60 * 1000), two = (n: number) => String(n).padStart(2, "0");
  return day.getFullYear() + "-" + two(day.getMonth() + 1) + "-" + two(day.getDate());
}

/* ---------- what the scouts see ---------- */

/** One robot in one match, as its scout saw it. */
export interface Told {
  match: number;
  seat: Seat;
  team: string;
  version: number; // of the form
  played: boolean;
  auto: number;
  teleop: number;
  broke: boolean;
  driver: string; // "4", or the words on the extra button
  defense: string;
  comments: string; // empty when there is nothing to say
  climbs: number | null; // null: this version of the form does not ask for it
}

const COMMENTS = ["", 'Fast, 2" off the ground', "=1+1 is no formula", "", "Größter Roboter, naïve driver 🤖", "Two lines,\nboth kept", ""];

/** Different for every robot and every match, and the same whenever the test runs. */
export function toldAbout(match: number, seat: Seat): Told {
  const n = match * 7 + SEATS.indexOf(seat) * 3;
  return {
    match, seat, team: teamAt(match, seat), version: 1, played: true,
    auto: n % 4, teleop: 1 + (n % 5), broke: n % 6 === 0,
    driver: n % 7 === 0 ? "Can’t tell" : String(1 + (n % 5)), defense: n % 3 === 0 ? "No defense" : String(1 + (n % 4)),
    comments: COMMENTS[n % COMMENTS.length]!, climbs: null,
  };
}

/* ---------- into the phone ---------- */

const tap = async (page: Page, button: string, times: number) => {
  for (let n = 0; n < times; n++) await page.getByRole("button", { name: button, exact: true }).click();
};
export async function enterCounts(page: Page, { auto, teleop, broke, climbs }: Told): Promise<void> {
  await tap(page, "Auto cycles, add one", auto);
  await tap(page, "Teleop cycles, add one", teleop);
  await tap(page, "Broke down?", broke ? 1 : 0);
  await tap(page, "Climbs, add one", climbs ?? 0);
}
export async function enterRest(page: Page, { driver, defense, comments }: Told): Promise<void> {
  await press(page, new RegExp("^" + driver + ",.*Driver rank$"));
  await press(page, new RegExp("^" + defense + ",.*Defense rank$"));
  if (comments) await page.getByRole("textbox", { name: "Comments" }).fill(comments);
}
/** In an open match form that is still empty. */
export async function enter(page: Page, told: Told): Promise<void> {
  if (!told.played) {
    await press(page, "Next: Finish");
    await press(page, "Save report");
    return press(page, "It did not play");
  }
  await enterCounts(page, told);
  await press(page, "Next: Finish");
  await enterRest(page, told);
  await press(page, "Save report");
}

/* ---------- out of the tables ---------- */

const untapped = ({ played, auto, broke, climbs }: Told): string =>
  (played ? [auto === 0 && "auto_cycles", !broke && "breakdown", climbs === 0 && "climbs"].filter(Boolean).join(" ") : "");

/** The row in the file for a spreadsheet, without the time of the save. */
export function csvRow(told: Told, event: string): string[] {
  const { match, seat, team, version, played, auto, teleop, broke, driver, defense, comments, climbs } = told;
  const quoted = comments.startsWith("=") ? "'" + comments : comments; // so that no spreadsheet calculates it
  const answers = [auto, teleop, broke ? "Yes" : "No", driver, defense, quoted || "no answer", climbs ?? "not asked"].map(String);
  return [
    event, "qm" + match, team, sideOf(seat), seat, SCOUTS[seat], played ? "played" : "did not play", String(version), untapped(told),
    ...(played ? answers : answers.map(() => "did not play")),
  ];
}
/** The row that other programs get straight from the database. */
export function viewRow(told: Told): Record<string, unknown> {
  const { match, seat, team, version, played, auto, teleop, broke, driver, defense, comments, climbs } = told;
  const number = (answer: string) => (played && /^\d$/.test(answer) ? Number(answer) : null);
  const extra = (answer: string) => (played && !/^\d$/.test(answer) ? answer : null);
  return {
    match: "qm" + match, team, seat, scout: SCOUTS[seat], outcome: played ? "played" : "did not play", form_version: version,
    not_tapped: untapped(told) || null, auto_cycles: played ? auto : null, teleop_cycles: played ? teleop : null, breakdown: played ? broke : null,
    driver_rank: number(driver), driver_rank_extra: extra(driver), defense_rank: number(defense), defense_rank_extra: extra(defense),
    comments: (played && comments) || null, climbs: played ? climbs : null,
  };
}

/** Every field of our tables stands in quotes, and only the end of a row is written as two signs. */
export const fieldsOf = (csv: string): string[][] =>
  csv.trimEnd().split("\r\n").map(line => [...line.matchAll(/"((?:[^"]|"")*)"/g)].map(([, field]) => field!.replaceAll('""', '"')));
export const inOrder = (a: Told, b: Told): number => a.match - b.match || a.seat.localeCompare(b.seat);
