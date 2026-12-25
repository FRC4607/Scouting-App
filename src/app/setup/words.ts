// Days and times in words. They are those of the place where the reader is.
import { count } from "../../shared/text.ts";
import type { EventInfo } from "../../shared/types.ts";

const MINUTE = 60_000;

/** "18 teams and 27 matches" */
export const sizeOf = ({ teams, matches }: Pick<EventInfo, "teams" | "matches">): string =>
  count(teams.length, "team") + " and " + count(matches.length, "match", "matches");

/** Practice events are marked, unless their name says it already. */
export const isMarked = ({ name, practice }: Pick<EventInfo, "name" | "practice">): boolean => practice && !/practice/i.test(name);

/* ---------- times ---------- */

/** "9:30 AM" */
export function clockOf(date: Date): string {
  const hours = date.getHours(), minutes = String(date.getMinutes()).padStart(2, "0");
  return (hours % 12 || 12) + ":" + minutes + (hours < 12 ? " AM" : " PM");
}

/** "Central Daylight Time", as it is where the reader is on that day */
export function zoneOf(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZoneName: "long" }).formatToParts(date);
  return parts.find(part => part.type === "timeZoneName")!.value;
}

/** "just now", "12 minutes ago", "3 hours ago", "on March 14" */
export function ago(at: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(at)) / MINUTE);
  if (minutes < 1) return "just now";
  if (minutes < 60) return count(minutes, "minute") + " ago";
  if (minutes < 24 * 60) return count(Math.floor(minutes / 60), "hour") + " ago";
  return "on " + dayInWords(dayOf(new Date(at)), now);
}

/** "today at 3:00 AM", "March 14 at 3:00 AM" */
export function moment(at: string, now: number): string {
  const date = new Date(at), day = dayOf(date);
  return (day === dayOf(new Date(now)) ? "today" : dayInWords(day, now)) + " at " + clockOf(date);
}

/* ---------- days, written like "2027-03-14" ---------- */

const two = (n: number) => String(n).padStart(2, "0");
export const dayOf = (date: Date): string => date.getFullYear() + "-" + two(date.getMonth() + 1) + "-" + two(date.getDate());

/** The day at 0:00, and minutes after that when they are given. */
export function dateOf(day: string, minutes = 0): Date {
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, date, 0, minutes);
}

/** "March 14", with the year when it is another one than now. */
export function dayInWords(day: string, now: number): string {
  const isThisYear = day.startsWith(new Date(now).getFullYear() + "-");
  return dateOf(day).toLocaleDateString("en-US", { month: "long", day: "numeric", ...(!isThisYear && { year: "numeric" }) });
}

/** "March 14", "March 12 to March 14" */
export const daysInWords = ({ starts, ends }: Pick<EventInfo, "starts" | "ends">, now: number): string =>
  [...new Set([starts, ends])].filter(Boolean).map(day => dayInWords(day, now)).join(" to ");
