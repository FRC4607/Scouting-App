// What state a report is in, worked out from numbers every time. Nothing here is ever stored, so nothing can get stuck.
import type { Begun, Held, HeldPhoto, HelloReply } from "../../shared/api.ts";
import { startAnswers } from "../../shared/form.ts";
import { isOver } from "../../shared/schedule.ts";
import type { Answer, FormDoc, Report } from "../../shared/types.ts";
import type { Entry, Photo, Proof } from "./entries.ts";

const PATIENCE = 3; // so often may the server refuse a photo or fail with a report before the scout reads about it

/** What only this window knows. */
export interface Now {
  here: ReadonlySet<string>; // photos whose bytes are on this phone
  sending: string | null; // id of the report or photo on its way
  failures: ReadonlyMap<string, number>; // by id, since the app was opened
}

/* ---------- reports ---------- */

/** The questions of a new report that start with a 0 or a No, by id. Nobody has touched them. */
export function freshlyUntapped(doc: FormDoc): string[] {
  const start = startAnswers(doc);
  return Object.keys(start).filter(id => start[id] === 0 || start[id] === false);
}

/** The server confirmed exactly what was saved last. */
export const isSent = (e: Entry): boolean => e.report !== null && e.sent?.revision === e.report.revision && e.sent.hash === e.hash;
/** The server named a newer copy from this same phone. Only the scout can say which one is right. */
const isBehind = (e: Entry): boolean => e.report !== null && !isSent(e) && e.theirs > e.report.revision;
export const isWaiting = (e: Entry): boolean => e.report !== null && !isSent(e) && !isBehind(e);

/* ---------- photos ---------- */

function isIn(report: Report | null, photo: Photo): boolean {
  const ids = report?.answers[photo.question];
  return Array.isArray(ids) && ids.includes(photo.id);
}
/** Photos of the last save. Those that are only in a draft are not sent yet. */
export const savedPhotos = (e: Entry): Photo[] => e.photos.filter(p => isIn(e.report, p));
/** Without those the scout has just taken out of the draft. */
const usedPhotos = (e: Entry): Photo[] => e.photos.filter(p => isIn(e.report, p) || isIn(e.draft, p));

export const isLost = (p: Photo, here: Now["here"]): boolean => !p.sent && (!here.has(p.id) || p.refused >= PATIENCE);
const lostPhotos = (e: Entry, here: Now["here"]): Photo[] => usedPhotos(e).filter(p => isLost(p, here));
const waitingPhotos = (e: Entry, here: Now["here"]): Photo[] => savedPhotos(e).filter(p => !p.sent && !isLost(p, here));

/* ---------- what the scout sees ---------- */

export interface KeptPhoto {
  id: string;
  question: string;
  sha256: string;
  state: "waiting" | "sent" | "lost";
}
/** One report on this phone, as the screens show it. */
export interface Kept {
  id: string;
  report: Report | null; // the last save; null while the first one is still being filled in
  draft: Report | null; // the working copy; null when nothing is being changed
  page: number; // open page of the draft
  taps: [question: string, before: Answer][]; // for Undo, survives a refresh
  photos: KeptPhoto[];
  state: "draft" | "waiting" | "sending" | "sent" | "trouble"; // worked out, never stored
  trouble: string | null; // what the scout has to do or should know about it, in a sentence
}

export function keptOf(e: Entry, now: Now): Kept {
  const { id, report, draft, page, taps } = e, trouble = troubleOf(e, now);
  const hasFailed = [e, ...savedPhotos(e)].some(x => (now.failures.get(x.id) ?? 0) >= PATIENCE);
  const photos = usedPhotos(e).map((p): KeptPhoto => {
    const state = p.sent ? "sent" : isLost(p, now.here) ? "lost" : "waiting";
    return { id: p.id, question: p.question, sha256: p.sha256, state };
  });
  // Nobody has to do anything about a server that fails. So the report goes on waiting, and the scout only reads why.
  const why = hasFailed ? "The server cannot take this report right now. It is safe on this phone and will be sent later." : null;
  return { id, report, draft, page, taps, photos, state: trouble ? "trouble" : stateOf(e, now), trouble: trouble ?? why };
}

function stateOf(e: Entry, now: Now): Kept["state"] {
  if (e.draft) return "draft";
  if (e.id === now.sending || e.photos.some(p => p.id === now.sending)) return "sending";
  return isSent(e) && savedPhotos(e).every(p => p.sent) ? "sent" : "waiting";
}

/** What only a person can put right. */
function troubleOf(e: Entry, now: Now): string | null {
  const lost = lostPhotos(e, now.here);
  if (lost.length) {
    const names = [...new Set(lost.map(p => p.label))].join(", ");
    return lost.length === 1
      ? "The photo for " + names + " is lost. Take it again."
      : lost.length + " photos are lost: " + names + ". Take them again.";
  }
  if (isBehind(e)) return "The server has a newer copy of this report. If this one is right, open it and save it again.";
  return e.aside;
}

/** How many things still have to be sent, how many reports only a person can put right, and how many were begun and not saved. */
export function countOf(all: Entry[], here: Now["here"]): { waiting: number; attention: number; unfinished: number } {
  return {
    waiting: all.filter(isWaiting).length + all.flatMap(e => waitingPhotos(e, here)).length,
    attention: all.filter(e => isBehind(e) || lostPhotos(e, here).length > 0).length,
    unfinished: all.filter(e => e.draft).length,
  };
}

/* ---------- comparing with the server ---------- */

export function heldOf({ id, report, hash }: Entry): Held | null {
  if (!report) return null;
  const { revision, form, version, event, match, team, seat } = report;
  return { id, revision, hash, form, version, event, match, team, seat };
}
export function begunOf({ id, draft }: Entry): Begun | null {
  if (!draft) return null;
  const { form, event, match, team, seat } = draft;
  return { id, form, event, match, team, seat };
}
export const heldPhotos = (e: Entry): HeldPhoto[] => savedPhotos(e).map(p => ({ id: p.id, report: e.id, sha256: p.sha256 }));

/** One mark for everything in a list. "All sent" means that the server has agreed to every mark this phone has now. */
export const marksOf = (reports: Held[], photos: HeldPhoto[]): string[] =>
  [...reports.map(r => [r.id, r.revision, r.hash].join(" ")), ...photos.map(p => p.id)];

/**
 * What the answer to hello means for one report and its photos. It takes back what the server has lost.
 * For a photo it also counts as a receipt, because photos are compared by their hash. For a report it does not:
 * the server lacks nothing either when it has a newer copy, so a report has to get its own receipt.
 * Gives back the same entry when there is nothing new. asked holds the ids of the photos that were in the list.
 */
export function afterHello(e: Entry, asked: ReadonlySet<string>, lacks: HelloReply["lacks"], proof: Proof): Entry {
  // The first proof stays. A new one is needed only when a backup was put back.
  const renewed = <P extends Proof>(old: P): P => (old.store === proof.store && old.at !== null ? old : { ...old, ...proof });
  const photos = e.photos.map((p): Photo => {
    if (!asked.has(p.id)) return p;
    const sent = lacks.photos.includes(p.id) ? null : renewed(p.sent ?? proof);
    return sent === p.sent ? p : { ...p, sent };
  });
  const isLacking = lacks.reports.includes(e.id), sent = isLacking ? null : e.sent && renewed(e.sent), theirs = isLacking ? 0 : e.theirs;
  const isSame = sent === e.sent && theirs === e.theirs && photos.every((p, n) => p === e.photos[n]);
  return isSame ? e : { ...e, photos, sent, theirs };
}

/* ---------- cleaning up ---------- */

/** What is known about the server. All times are its own. */
interface Server {
  store: string;
  backedUpAt: string | null;
  now: string | null;
  event: string | null; // key of the event that is chosen
}

/**
 * May this phone forget a report? Only when its event is over and a backup covers it, and never one that was only set aside.
 * The proof must come from the same store: after a backup was put back, a newer backup says nothing about what was lost.
 */
export function mayGo(e: Entry, server: Server): boolean {
  if (e.draft || e.aside || !isSent(e) || !e.photos.every(p => p.sent)) return false;
  if (e.report!.event === server.event) return false; // it still goes on, and when its dates say something else, somebody typed them wrong
  if (server.backedUpAt === null || server.now === null || !isOver(e, Date.parse(server.now))) return false;
  const backup = Date.parse(server.backedUpAt), proofs = [e.sent, ...e.photos.map(p => p.sent)];
  return proofs.every(proof => proof?.store === server.store && proof.at !== null && Date.parse(proof.at) < backup);
}
