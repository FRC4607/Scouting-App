// How far the pits are: the reports of this phone, and what the server has heard from all others.
import type { Design } from "../../shared/api.ts";
import { bundle } from "../phone/bundle.ts";
import { kept, type Kept } from "../phone/queue.ts";
import { teamName } from "./lookup.ts";
import { reportFor } from "./reports.ts";

export interface Pit {
  team: string;
  name: string;
  state: "to do" | "started" | "done" | "needs attention" | "done on another phone";
  report: string | null; // its id on this phone
}

const reportedFor = (form: Design): string[] => bundle.value?.reported[form.id] ?? [];

/** Every team of the event, and those that were typed by hand on any phone. */
export function pitsOf(form: Design): Pit[] {
  const { event } = bundle.value ?? {};
  if (!event) return [];
  const typed = kept.value.map(k => (k.draft ?? k.report)!).filter(r => r.form === form.id && r.event === event.key).map(r => r.team);
  const teams = new Set([...event.teams.map(t => t.number), ...reportedFor(form), ...typed.filter(team => team !== null)]);
  return [...teams].map(team => pitOf(form, team));
}

function pitOf(form: Design, team: string): Pit {
  const found = reportFor(form, { match: null, seat: null, team });
  const elsewhere = reportedFor(form).includes(team) ? "done on another phone" : "to do";
  return { team, name: teamName(team), state: found ? stateOf(found) : elsewhere, report: found?.id ?? null };
}
function stateOf({ report, state }: Kept): Pit["state"] {
  if (!report) return "started";
  return state === "trouble" ? "needs attention" : "done";
}

export const isElsewhere = ({ state }: Pit): boolean => state === "done on another phone";
export const isDone = ({ state }: Pit): boolean => state !== "to do" && state !== "started";
/** "5 of 18 done, 2 on other phones" */
export function progressOf(pits: Pit[]): string {
  const done = pits.filter(isDone).length, others = pits.filter(isElsewhere).length;
  return done + " of " + pits.length + " done" + (others ? ", " + others + (others === 1 ? " on another phone" : " on other phones") : "");
}
