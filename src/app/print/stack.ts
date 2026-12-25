// Which sheets come out of the printer, and in which order.
import { SEATS, teamIn } from "../../shared/schedule.ts";
import type { About, EventInfo, Match, Seat } from "../../shared/types.ts";

/** What is already printed at the top of a sheet. Everything is empty on a blank one. */
export interface Sheet {
  match: string | null;
  team: string | null;
  name: string; // of the team
  seat: Seat | null;
  red: string[]; // the robots of the match, for a ranking
  blue: string[];
}
export const BLANK: Sheet = { match: null, team: null, name: "", seat: null, red: [], blue: [] };

export interface Wish {
  seat: Seat | null; // null: all six
  from: string | null; // key of the first match; null: from the start
  to: string | null; // key of the last one; null: to the end
}

/** The matches from one to the other. It does not matter which of the two is played first. */
function between(matches: Match[], { from, to }: Wish): Match[] {
  const place = (key: string | null, otherwise: number) => {
    const at = matches.findIndex(match => match.key === key);
    return at < 0 ? otherwise : at;
  };
  const ends = [place(from, 0), place(to, matches.length - 1)];
  return matches.slice(Math.min(...ends), Math.max(...ends) + 1);
}

/** One stack for each scout, sorted by match. For a form about a team or about a whole match there is one stack for everybody. */
export function stacksOf(about: About, event: EventInfo, wish: Wish): Sheet[][] {
  if (about === "team") return [event.teams.map(({ number, name }) => ({ ...BLANK, team: number, name }))];

  const matches = between(event.matches, wish);
  if (about === "match") return [matches.map(sheetOf)];

  const names = new Map(event.teams.map(team => [team.number, team.name]));
  const seats = wish.seat ? [wish.seat] : SEATS;
  return seats.map(seat => matches.map(match => {
    const team = teamIn(match, seat);
    return { ...sheetOf(match), seat, team, name: names.get(team ?? "") ?? "" };
  }));
}
const sheetOf = ({ key, red, blue }: Match): Sheet => ({ ...BLANK, match: key, red, blue });

/** One page of paper. */
export interface Page {
  part: number; // which page of its sheet, when a sheet needs more than one
  places: (Sheet | null)[]; // from left to right and from top to bottom; null stays empty
}

/**
 * Every stack starts on a new page, so each scout gets pages of his own.
 * forCutting: a whole stack is cut at once, and then the piles are laid on each other. So the next sheet lies below and not beside.
 */
export function pagesOf(stacks: Sheet[][], { perPage, parts }: { perPage: number; parts: number }, forCutting: boolean): Page[] {
  const pages: Page[] = [];
  for (const stack of stacks) {
    const count = Math.ceil(stack.length / perPage);
    for (let page = 0; page < count; page++) {
      const places = Array.from({ length: perPage }, (_, place) => stack[forCutting ? place * count + page : page * perPage + place] ?? null);
      for (let part = 0; part < parts; part++) pages.push({ part, places });
    }
  }
  return pages;
}
