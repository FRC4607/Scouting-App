// Looks up what this phone knows: the look, which form belongs on which screen, the teams and the matches. And the words for them.
import { computed, watchEffect } from "vue";
import type { Design } from "../../shared/api.ts";
import { matchName, seatName } from "../../shared/schedule.ts";
import type { FormDoc, LookDoc, Match, Report } from "../../shared/types.ts";
import { bundle, isAdmin, matchForm, online } from "../phone/bundle.ts";

const designs = computed(() => bundle.value?.designs ?? []);

/* ---------- the look ---------- */

export const look = computed(() => designs.value.find(d => d.kind === "look")?.live.doc as LookDoc | undefined);
export const appName = computed(() => look.value?.app ?? "CIS Scouting");

/**
 * The words on the tab of the browser, and what a screen reader says first about a window.
 * They follow the title for as long as the screen is there.
 */
export function nameWindow(title: () => string): void {
  watchEffect(() => { document.title = [title(), appName.value].filter(Boolean).join(", "); });
}

/* ---------- forms ---------- */

// A form says what it is about, so no name of a form stands in the code.
export const aboutOf = (form: Design): FormDoc["about"] => (form.live.doc as FormDoc).about;
export const titleOf = (form: Design | undefined): string => (form ? (form.live.doc as FormDoc).title : "Report");
/** The live form a report belongs to. None when the form was put away. */
export const formOf = (report: Report): Design | undefined => designs.value.find(d => d.id === report.form);

const forms = computed(() => designs.value.filter(d => d.kind === "form"));
/** Forms about a team, for the pits. */
export const pitForms = computed(() => forms.value.filter(form => aboutOf(form) === "team"));
/** All others, such as the ranking after a match. */
export const otherForms = computed(() => forms.value.filter(form => form !== matchForm.value && !pitForms.value.includes(form)));

/* ---------- teams and matches ---------- */

export const teamName = (team: string | null): string => bundle.value?.event?.teams.find(t => t.number === team)?.name ?? "";

/** The schedule of an event. Only that of the active one is on this phone. A report of another event must not take its robots from there. */
export const matchesOf = (event: string | undefined): Match[] =>
  (event === bundle.value?.event?.key ? bundle.value?.event?.matches ?? [] : []);
export const matchOf = (key: string | null, event = bundle.value?.event?.key): Match | null =>
  matchesOf(event).find(m => m.key === key) ?? null;

/** "2:45 PM", in the way this phone writes times, and "Fri 2:45 PM" when that is not today. */
export function timeOf(match: Match): string {
  if (!match.time) return "";
  const date = new Date(match.time * 1000), isToday = date.toDateString() === new Date().toDateString();
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(!isToday && { weekday: "short" }) });
}

/** "Q14, Red 2, 9974" */
export const placeName = ({ match, seat, team }: Pick<Report, "match" | "seat" | "team">): string =>
  [match && matchName(match, true), seat && seatName(seat), team].filter(Boolean).join(", ");

/** Without an event nothing can be reported. An admin reads what to do, everybody else whom to ask. */
export const noEvent = computed(() =>
  "No event is active yet. " + (isAdmin.value ? "Choose one in Setup." : "Ask an admin to choose one."));
/** The schedule comes in the morning, when many tablets are in the hall already. Without signal none of them can know that it is there. */
export const noSchedule = computed(() =>
  (online.value ? "There is no schedule yet." : "This device has no schedule yet. Take it to a signal once."));
