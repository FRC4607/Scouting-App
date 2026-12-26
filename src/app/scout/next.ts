// What this phone scouts next: the robot it watches, the match, and the report about it when one was started.
import { computed, ref } from "vue";
import { nextMatch, SEATS, teamIn } from "../../shared/schedule.ts";
import { isSame } from "../../shared/text.ts";
import type { Match, Seat } from "../../shared/types.ts";
import { reportFor } from "../common/reports.ts";
import { bundle, matchForm, phoneTime } from "../phone/bundle.ts";
import { lastMatch, lastStart, type Place } from "../phone/queue.ts";
import { read, write } from "../phone/store.ts";
import { onNews, tell } from "../phone/windows.ts";

/* ---------- the robot ---------- */

// It is the one an admin has planned for this scout, until the scout picks another one here.
interface Choice {
  seat: Seat;
  planned: Seat | null; // what the plan said when the scout picked
}
const choice = ref<Choice | null>(null);

/** Phones and the plan know a scout only by the first name. */
export const isMe = (name = ""): boolean => name.trim() !== "" && isSame(name, bundle.value?.me.name ?? "");
const planned = computed(() => SEATS.find(seat => isMe(bundle.value?.seats[seat])) ?? null);

/**
 * Whoever spoke last counts. When an admin changes the plan for this scout after the scout has picked, the plan counts again. When it has this
 * scout no more, somebody else watches that robot now, and the phone asks.
 */
export const seat = computed<Seat | null>(() => {
  const isSamePlan = planned.value === (choice.value?.planned ?? null);
  return isSamePlan ? choice.value?.seat ?? planned.value : planned.value;
});

/** Whom the plan has for this robot, when that is somebody else. Then two may be watching the same one. */
export const plannedInstead = computed(() => {
  const name = seat.value && bundle.value?.seats[seat.value];
  return name && !isMe(name) ? name : "";
});

export async function pickSeat(next: Seat): Promise<void> {
  choice.value = { seat: next, planned: planned.value };
  await write(d => d.put("kv", "seat", { ...choice.value }));
  tell({ seat: true });
}

/** Without an answer from the storage the plan counts, or the scout picks again. */
async function readChoice(): Promise<void> {
  choice.value = (await read(d => d.get<Choice>("kv", "seat")).catch(() => undefined)) ?? choice.value;
}
onNews(news => { if ("seat" in news) void readChoice(); }); // another window has picked
void readChoice();

/* ---------- the match ---------- */

export const next = computed(() => nextMatch(bundle.value?.event?.matches ?? [], lastMatch.value, lastStart.value, phoneTime.value / 1000));

/** The robot this phone watches in this match. */
export const placeIn = (match: Match): Place => ({ match: match.key, seat: seat.value, team: seat.value && teamIn(match, seat.value) });

/** The report about a match, when it was started and is not finished. */
function draftFor(match: Match) {
  const found = matchForm.value && reportFor(matchForm.value, placeIn(match));
  return found?.draft ? found : null;
}
export const nextDraft = computed(() => next.value.match && draftFor(next.value.match));
/** The same with the number that the scout has typed into the report that was started. */
export const placeNow = (match: Match): Place => ({ ...placeIn(match), team: (draftFor(match)?.draft ?? placeIn(match)).team });
