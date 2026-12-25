// What can happen on a random event day: what a scout does with one report, and bad weather. The same number always gives the same day.
import type { Answer, Answers } from "../../../src/shared/types.ts";
import type { Dice } from "../dice.ts";
import type { State } from "./page/main.ts";
import type { Trick, World } from "./server.ts";

/* ---------- the scout ---------- */

const COUNTS = ["q_auto", "q_teleop"];
export const PHOTOS = ["q_front", "q_shooter", "q_intake"];
/** The answers of a report that was just started, see forms.ts. */
export const START: Record<"match" | "pit", Answers> = {
  match: { q_auto: 0, q_teleop: 0, q_broke: false, q_driver: null, q_comments: null },
  pit: { q_height: null, q_front: null, q_shooter: null, q_intake: null, q_notes: null },
};

/** What must be on the phone for one report. */
export interface Truth extends State {
  slug: "match" | "pit";
}
export interface Act {
  what: string;
  work: (args: readonly unknown[]) => Promise<unknown>; // runs in the page and gets the id of the report first
  args?: unknown[];
  /** What the phone may have afterwards, the last one when nothing goes wrong. null when only the phone can know, as for a new photo. */
  outcomes: State[] | null;
}

export const correcting = (truth: Truth): Act => ({
  what: "corrects", work: ([id]) => window.phone.hands.change(id as string), outcomes: [{ ...truth, draft: truth.saved }],
});
export const throwingAway = (truth: Truth): Act => ({
  what: "throws away", work: ([id]) => window.phone.drop(id as string), outcomes: [{ ...truth, draft: null }],
});
export const saving = (truth: Truth): Act => ({
  what: "saves", work: ([id]) => window.phone.hands.save(id as string),
  outcomes: [{ ...truth, saved: truth.draft, draft: null, revision: truth.revision + 1 }],
});

export function tapping(truth: Truth, dice: Dice): Act {
  const taps = Array.from({ length: 1 + dice.below(5) }, () => [dice.pick(COUNTS), dice.below(30)] as const);
  let draft = truth.draft!;
  const outcomes = taps.map(([question, value]) => ({ ...truth, draft: (draft = { ...draft, [question]: value }) }));
  return {
    what: "taps " + taps.length, args: [taps], outcomes,
    work: async ([id, taps]) => {
      for (const [question, value] of taps as [string, number][]) await window.phone.hands.tap(id as string, question, value);
    },
  };
}

/** Takes a photo, or takes one out again. */
export function photo(truth: Truth, dice: Dice): Act {
  const question = dice.pick(PHOTOS), old = (truth.draft![question] ?? []) as string[];
  if (old.length && dice.chance(25)) {
    const others = old.slice(1), draft = { ...truth.draft, [question]: others };
    return {
      what: "takes a photo out", args: [question, others], outcomes: [{ ...truth, draft }],
      work: ([id, question, ids]) => window.phone.hands.tap(id as string, question as string, ids as Answer),
    };
  }
  return {
    what: "takes a photo", args: [question, dice.below(1000)], outcomes: null,
    work: async ([id, question, seed]) => {
      const { hands } = window.phone;
      await hands.photo(id as string, question as string, await hands.drawing(120, 90, seed as number));
    },
  };
}

/* ---------- the weather ---------- */

const WEATHER: Record<string, { percent: number; tricks: Trick[] }> = {
  fine: { percent: 0, tricks: ["cut"] },
  flaky: {
    percent: 40,
    tricks: ["cut", "lose", "lose", "html", "hold", 500, "html 502", "nonsense", "wrong id", "wrong hash", "wrong revision", 401],
  },
  "bad for photos": { percent: 50, tricks: [400, 413, "html 413"] },
  "no signal": { percent: 100, tricks: ["cut"] },
  "hotel Wi-Fi": { percent: 100, tricks: ["html"] },
  "a broken server": { percent: 100, tricks: [500] },
};
export const weathers = Object.keys(WEATHER);

/** From now on this happens to the calls of the phone. A reply that is held back comes a little later. */
export function setWeather(world: World, name: string, dice: Dice): void {
  const { percent, tricks } = WEATHER[name]!;
  world.release();
  world.trick = ({ method, path }) => {
    const isPhoto = method === "PUT" && path.startsWith("/api/photos/");
    if ((name === "bad for photos" && !isPhoto) || !dice.chance(percent)) return null;
    const trick = dice.pick(tricks);
    if (trick === "hold") setTimeout(() => world.release(), 5 + dice.below(600));
    return trick;
  };
}
