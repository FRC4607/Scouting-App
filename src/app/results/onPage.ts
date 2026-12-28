// What a result tile gets from the screen it stands on. TilePage.vue provides it, for the result screens and for the editor.
import { ref, type InjectionKey, type Ref } from "vue";
import type { NewResults } from "../../shared/api.ts";
import type { Coverage } from "../../shared/coverage.ts";
import type { Results } from "../../shared/results.ts";
import type { EventAnalysis, PageDoc, Seat } from "../../shared/types.ts";

export interface OnPage {
  page: PageDoc;
  results: Results; // of all reports of the event that count
  analysis: EventAnalysis | null; // external TBA COPR/OPR/prior + Statbotics EPA
  ourTeam: string; // e.g. "4607", for highlighting our matches in Match Planner
  team: string | null; // the one the screen is about
  coverage: Coverage | null; // which match reports are in and where the others are. null without an event
  phones: NewResults["phones"];
  seats: Partial<Record<Seat, string>>; // who watches which robot, by the plan
  isAdmin: boolean;
  asOf: number; // ms, when the server said all this. Without signal it stays behind, or every phone would seem silent because this one is
  /** The address of a picture for an <img>, or null when there is none. Rejects when the answer of the server gets lost. */
  picture(id: string): Promise<string | null>;
}
/** All of it can change while the screen is open, so a tile reads it inside of computed(). */
export const ON_PAGE: InjectionKey<OnPage> = Symbol("page");

/** What somebody does to see what lies beside: with a finger, or with a mouse. */
export const SWIPE = matchMedia("(pointer: coarse)").matches ? "Swipe" : "Scroll";

const stayed = new Map<string, Ref>();
/**
 * Like ref(), but it is as it was when somebody has looked at a team and comes back, such as the order of a table. It lasts until the app
 * is closed. name is the id of a tile, or words that nobody else uses.
 */
export function stays<T>(name: string, start: T): Ref<T> {
  if (!stayed.has(name)) stayed.set(name, ref(start));
  return stayed.get(name)!;
}
