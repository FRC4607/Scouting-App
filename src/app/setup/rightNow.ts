// What is wrong with the setup right now, in sentences.
// What is broken comes first, then what somebody should do next, and last what is only good to know.
import type { Status } from "../../shared/api.ts";
import { CURRENT, phonesToFind } from "../../shared/coverage.ts";
import { DAY, isOn, isOver } from "../../shared/schedule.ts";
import { count, list } from "../../shared/text.ts";
import { dayInWords, moment } from "../common/times.ts";
import type { IconName } from "../style/icons.ts";
import { gapsIn, type Design } from "./words.ts";

/** The parts of the Setup screen, as they are called in the address of a link. */
export type PartId = "event" | "scouts" | "phones" | "forms" | "tables" | "safety";

/** One sentence, and which part of the screen puts it right. */
interface Line {
  icon: IconName;
  part: PartId;
  says: string;
  link?: [address: string, words: string]; // to another screen, when it is put right there
}
type Rule = [icon: IconName, part: PartId, says: string | null, link?: Line["link"]];
const linesFrom = (rules: Rule[]): Line[] => rules.flatMap(([icon, part, says, link]) => (says ? { icon, part, says, link } : []));

/** What is broken has the sign for it, and all others show what they are about. now is the time of the server. */
export function problemsOf(status: Status, now: number): Line[] {
  const { designs, strays, tables, backup } = status, gaps = designs.filter(design => design.gaps);
  const isNew = !backup?.at && !backup?.problem; // on the first day of a server nothing is broken yet
  return linesFrom([
    ["alert", "safety", serverProblem(status)],
    ["alert", "safety", isNew ? null : backupProblem(status, now)],
    ["alert", "tables", tables.problem],
    ["clock", "event", eventProblem(status, now)],
    ["archive", "safety", isNew ? backupProblem(status, now) : null],
    ["phone", "phones", phoneProblem(status)],
    ["wifioff", "phones", silenceProblem(status, now)],
    ["tablet", "phones", oldProblem(status, now)],
    ["list", "tables", strayProblem(status), ["/reports#" + strays?.event, "Reports"]],
    ["list", "tables", oddProblem(status), ["/reports#look", "Reports"]],
    ["archive", "safety", asideProblem(status)],
    ["bars", "forms", gapsIn(gaps), editorOf(gaps)],
  ]);
}
/** Nothing is wrong with that, so it may stand below "Everything is in order". Which reports are missing only the event board works out. */
export function notesOf({ designs, event }: Status, now: number): Line[] {
  const hasMatches = event && !event.practice && event.matches.length > 0 && isOn(event, now);
  const those = designs.filter(({ changes, live, isAway }) => changes && !(live && isAway)); // what is off the phones can wait
  const inWords = ({ kind, title, live, changes }: Design) =>
    (live ? count(changes, "change") + " in " : "") + (kind === "look" ? "the look" : title);
  return linesFrom([
    ["bars", "tables", hasMatches ? "The event board says which reports are missing." : null, ["/results/board", "Results"]],
    ["pencil", "forms", those.length ? "Not published yet: " + list(those.map(inWords)) + "." : null, editorOf(those)],
  ]);
}

function eventProblem({ event, tba, loaded }: Status, now: number): string | null {
  if (!event) return "No event is active, so scouts have no matches. Choose one or load one.";
  if (event.practice) return event.name + " is active, and it is only for practice. Choose the real event before it begins.";
  if (isOver(event, now)) return event.name + " ended on " + dayInWords(event.ends, now) + ". Choose the next event before it begins.";
  if (!isOn(event, now) || event.matches.length) return null;
  const itself = tba && loaded && "It comes by itself when The Blue Alliance has it, often only on the first morning. Or type it by hand.";
  return event.name + " has no schedule yet. " + (itself || "Type it by hand.");
}

function phoneProblem({ devices }: Status): string | null {
  const holding = devices.filter(device => device.waiting > 0), names = holding.map(device => device.name + " (" + device.waiting + ")");
  if (!holding.length) return null;
  const [phones, them] = holding.length === 1 ? ["1 phone still holds", "it"] : [holding.length + " phones still hold", "them"];
  return phones + " reports or photos that are not here yet: " + list(names) + ". Take " + them + " to a signal and open the app.";
}

const MOST = 5; // names in one sentence

/** A phone without signal cannot say what it holds. The event board names the same phones, and those that hold something stand above. */
function silenceProblem({ event, devices }: Status, now: number): string | null {
  if (!event || event.practice || !isOn(event, now)) return null;
  const { found, off } = phonesToFind(devices, event, now);
  const [today, before] = [found, off].map(phones => phones.filter(({ waiting }) => !waiting).map(({ name }) => name)) as [string[], string[]];
  if (!today.length && !before.length) return null;
  const were = (names: string[]) => list(names.length > MOST ? [...names.slice(0, MOST - 1), names.length - MOST + 1 + " more"] : names)
    + (names.length > 1 ? " were" : " was") + " last heard of ";
  // Those from another day are most likely only switched off, so in the morning they must not hide the one that matters.
  const others = before.length ? ", and " + count(before.length, "other phone") + " yesterday or before" : "";
  const when = today.length ? were(today) + "more than an hour ago" + others : were(before) + "yesterday or before";
  return when + ". There may be reports on " + (today.length + before.length > 1 ? "those phones" : "that phone") + " that nobody here knows of.";
}

/** An answer in them does not fit, or their scout has contradicted a correction. */
const oddProblem = ({ odd }: Status): string | null => (odd ? count(odd, "report needs", "reports need") + " a look." : null);

function asideProblem({ aside }: Status): string | null {
  if (!aside.length) return null;
  const them = aside.length === 1 ? "it" : "them";
  return count(aside.length, "upload was", "uploads were") + " set aside, because the server could not take " + them + " as sent.";
}

const LONGEST = 36 * 60 * 60_000; // ms; from one night to the next, and some patience

function backupProblem({ backup }: Status, now: number): string | null {
  if (!backup) return null;
  if (backup.problem) return backup.problem;
  if (!backup.at) return "There is no backup yet. The server makes one every night at 3.";
  if (now - Date.parse(backup.at) < LONGEST) return null;
  return "The last backup is from " + moment(backup.at, now) + ". The server should make one every night.";
}

/* ---------- the server ---------- */

const LITTLE = 2e9; // bytes. With less than half of that the server takes no photos any more
export const inGB = (bytes: number): string => (bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0) + " GB";

export function serverProblem({ canStore, room }: Status): string | null {
  if (!canStore) return "The server cannot store anything. Its disk may be full.";
  return room !== null && room < LITTLE ? "The disk of the server is almost full. Only " + inGB(room) + " are left." : null;
}

/* ---------- reports in the wrong event ---------- */

function strayProblem({ event, events, strays }: Status): string | null {
  if (!strays) return null;
  const where = events.find(({ key }) => key === strays.event)?.name ?? strays.event;
  return count(strays.count, "report") + " from " + event!.name + " went to " + where + ", so " + (strays.count > 1 ? "they do" : "it does")
    + " not count here. Move " + (strays.count > 1 ? "them." : "it.");
}

/* ---------- old forms on a device ---------- */

/** A device that was not heard of since the last change cannot have it. */
export const isBehind = ({ seenAt }: Status["devices"][number], { changedAt }: Status): boolean =>
  !!seenAt && !!changedAt && Date.parse(seenAt) < Date.parse(changedAt);
/** What it still has then: from before 8:31 AM, or from before March 5 at 7:13 PM, because the day alone would be too long ago. */
export const oldForms = ({ changedAt }: Status, now: number): string =>
  "the forms and the schedule from before " + moment(changedAt!, now).replace("today at ", "") + ".";

/** On a day of the event, about the devices that are there. Right after a change most of them get it by themselves. */
function oldProblem(status: Status, now: number): string | null {
  const { event, devices, changedAt } = status, there = Date.parse(event?.starts ?? "") - DAY;
  if (!event || event.practice || !isOn(event, now) || now - Date.parse(changedAt!) < CURRENT) return null;
  const old = devices.filter(device => isBehind(device, status) && Date.parse(device.seenAt!) > there).length;
  if (!old) return null;
  return count(old, "device still has", "devices still have") + " " + oldForms(status, now)
    + " Take " + (old > 1 ? "them" : "it") + " to a signal once.";
}

/* ---------- forms and screens ---------- */

/** The way into the editor when it is about one of them. When it is about several, the list of all of them says more. */
const editorOf = ([one, ...more]: Design[]): Line["link"] => (one && !more.length ? ["/edit/" + one.slug, "Edit"] : undefined);
