// The ways into the form screen: a new report, one that is not finished, one with a lost photo, and the one that was open before a crash.
import type { Design } from "../../shared/api.ts";
import type { About } from "../../shared/types.ts";
import { bundle } from "../phone/bundle.ts";
import { begin, change, keepDraft, kept, versionOf, type Kept, type Place } from "../phone/queue.ts";
import { read, write } from "../phone/store.ts";
import { go, path } from "../route.ts";
import { aboutOf } from "./lookup.ts";
import { hush, say } from "./said.ts";

type FormId = Pick<Design, "id">; // a report can belong to a form that is not live any more

/** What this phone has about a place at an event: an unfinished report first, else the newest saved one. What was taken back is none. */
export function reportFor(form: FormId, { match, team, seat }: Place, event = bundle.value?.event?.key): Kept | undefined {
  const here = kept.value.filter(k => {
    const r = (k.draft ?? k.report)!, isSameRobot = seat || r.seat ? r.seat === seat : r.team === team;
    return r.form === form.id && r.event === event && r.match === match && isSameRobot && !r.takenBack;
  });
  return here.find(k => k.draft) ?? here[0];
}

const ABOUT: Record<About, string> = { robot: "robot in this match", team: "team", match: "match" };
/** Two reports about one robot in one match count once in the end, but most of the time the second one is a mistake. */
export function tellIfReported(form: FormId, about: About, { match, seat, team }: Place): void {
  const place = [match, seat].filter(Boolean).join(" ") || team; // as src/server/db/reports.ts writes it
  if (!bundle.value?.reported[form.id]?.includes(place!)) return hush(); // it may still say so about the robot before
  say("Another phone has sent a report about this " + ABOUT[about] + ". This will be a second one.");
}

/** Goes on with an unfinished report about the same robot. One that is saved is opened, because a second one would count twice. */
export async function startReport(form: Design, place: Place): Promise<void> {
  const before = reportFor(form, place);
  if (before && !before.draft) {
    go("/fill/" + before.id);
    return say("You have saved this report before. You can correct it here. "
      + "When the match is played again, take it back and start a new one."); // or its counts go on from those of the first time
  }
  const id = await begin(form, place), { draft, page, taps } = kept.value.find(k => k.id === id)!;
  // The unfinished one may carry another number for this robot. What the scout has said now is the latest.
  if (draft!.team !== place.team) await keepDraft({ id, draft: { ...draft!, team: place.team }, page, taps });
  go("/fill/" + id);
  if (!before) tellIfReported(form, aboutOf(form), place);
}

/* ---------- a photo that is lost ---------- */

export const hasLost = ({ photos }: Kept): boolean => photos.some(photo => photo.state === "lost");

/** Opens the report where the photo belongs, with the place for it empty. */
export async function takeAgain({ id, photos }: Kept): Promise<void> {
  await change(id);
  const { doc } = await versionOf(id), { draft, taps } = kept.value.find(k => k.id === id)!;
  const lost = photos.filter(photo => photo.state === "lost"), answers = { ...draft!.answers };
  for (const { id: photo, question } of lost) {
    const others = (answers[question] as string[] | null)?.filter(other => other !== photo) ?? [];
    answers[question] = others.length ? others : null;
  }
  const page = doc.pages.findIndex(p => p.items.some(item => item.id === lost[0]?.question));
  await keepDraft({ id, draft: { ...draft!, answers }, page: Math.max(0, page), taps });
  go("/fill/" + id);
}

/* ---------- after a crash ---------- */

// Phones close a web app without asking, for example while its scout takes a photo. Opened again it starts on the Scout screen.
// So the phone remembers which form was open. Without this it is one more tap, so a storage that fails is no problem here.

export const rememberOpen = (id: string | null): Promise<void> =>
  write(d => (id ? d.put("kv", "open", id) : d.remove("kv", "open"))).catch(() => {});

export async function openAgain(): Promise<void> {
  const id = await read(d => d.get<string>("kv", "open")).catch(() => undefined);
  if (path.value === "/" && kept.value.some(k => k.id === id && k.draft)) go("/fill/" + id);
}
