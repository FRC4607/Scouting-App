// Every address the app calls, with what it sends and what comes back.
import type { Asked, Doc, EventInfo, Fix, Report, Seat, Version } from "./types.ts";

/** Errors always come back as JSON with a sentence a person can read. Anything else did not come from our server. */
export interface ApiError {
  error: string;
}

/** POST /api/join. The answer is Me, and it sets a cookie that scripts cannot read. */
export interface Join {
  code: string;
  name: string;
  installation: string; // made once on this phone; only the same installation may replace its reports
  sameName?: boolean; // the scout knows that another phone has this name already. Without it the answer is 409 and says so
}
export interface Me {
  device: string;
  name: string;
  admin: boolean;
  installation: string; // as in Join; a phone whose storage was cleared takes it from here
}

export interface Design {
  id: string;
  slug: string; // "match", "pit", "ranking", "look": the file name and the name of the table
  kind: Doc["kind"];
  position: number;
  live: Version;
  asked: Asked[]; // empty for pages and the look
}

/** GET /api/bundle: everything a phone needs to work without signal. */
export interface Bundle {
  store: string; // changes when a backup was put back
  tag: string; // changes when anything in here changes; also sent as ETag
  designs: Design[];
  event: EventInfo | null;
  seats: Partial<Record<Seat, string>>; // who watches which robot, first names
  reported: Record<string, string[]>; // by id of a form: what has a report at this event, from any phone: "qm14 red2", "qm14" or "9971"
  me: Me;
  backedUpAt: string | null; // the last complete backup; a phone keeps its copies until one covers them
}

/** One report a phone holds, sent or not. */
export interface Held {
  id: string;
  revision: number;
  hash: string;
  form: string;
  version: string;
  event: string;
  match: string | null;
  team: string | null;
  seat: Seat | null;
}
export interface HeldPhoto {
  id: string;
  report: string;
  sha256: string;
}

/**
 * POST /api/hello, at the start and at the end of every sending pass.
 * The phone lists what it holds and the server says what it lacks. This covers a lost reply,
 * a lost photo file and a restored backup with one rule.
 */
export interface Hello {
  app: string; // build of the app on this phone
  name: string; // of the scout who has this phone now; it can change without the team code
  store: string | null;
  draws: string[]; // widget types this app knows
  versions: string[]; // design versions this phone holds
  reports: Held[];
  photos: HeldPhoto[];
  unfinished: number; // reports and corrections that somebody has begun and not saved
}
export interface HelloReply {
  store: string;
  tag: string;
  lacks: { reports: string[]; photos: string[]; versions: string[] };
}

/** PUT /api/reports/:id. Counts as sent only when the reply names id, revision and hash. */
export interface SendReport {
  report: Report;
  hash: string;
  clock: string; // the phone's time now, to see how far its clock is off
}
export interface Receipt {
  id: string;
  revision: number;
  hash: string;
  aside?: string; // kept, but a person has to look at it; the sentence says why
}

/** PUT /api/photos/:id with the JPEG as body and these headers. Counts as sent only when the reply names id and hash. */
export const PHOTO_HEADERS = { report: "x-report", question: "x-question", sha256: "x-sha256" } as const;
export interface PhotoReceipt {
  id: string;
  sha256: string;
}

/** PUT /api/versions/:id: a phone hands back a published form the server lost with a restored backup. */
export interface HandBack {
  version: Version;
}
/** Counts as sent only when it names id and hash. */
export interface VersionReceipt {
  id: string;
  hash: string;
  aside?: string; // as in Receipt
}

/* ---------- admins only ---------- */

/** POST /api/admin/open: a personal link works once and makes this phone or laptop an admin device. The answer is Me, with the cookie. */
export interface OpenInvite {
  invite: string;
  installation: string;
  name: string;
}

export interface Device {
  id: string;
  name: string;
  admin: boolean;
  app: string | null; // build of the app it runs
  seenAt: string | null;
  joinedAt: string | null; // null: an admin link nobody has opened yet
  waiting: number; // reports and photos it still held at the last contact
  unfinished: number; // as in Hello
}

/** GET /api/admin/status: everything the Setup screen shows. Every address below that changes the setup answers with the new Status. */
export interface Status {
  teamCode: string;
  event: EventInfo | null;
  loaded: boolean; // this event came from The Blue Alliance, so it can be loaded again
  events: { key: string; name: string; starts: string; ends: string; practice: boolean }[];
  seats: Partial<Record<Seat, string>>;
  devices: Device[];
  designs: {
    slug: string;
    kind: Doc["kind"];
    title: string;
    versions: number;
    hasNewer: boolean; // a phone has brought back a version that is newer than the live one
    isAway: boolean; // no phone offers it
  }[];
  aside: { id: number; what: string; why: string; at: string }[]; // uploads nobody has looked at yet, the newest first
  backup: { at: string | null; copiedAt: string | null; problem: string | null } | null; // null in development, which makes none
  tables: { problem: string | null }; // the views for outside tools
  tba: boolean; // a key for The Blue Alliance is set
  links: boolean; // there are links to the tables that work without signing in
  exportKey?: string; // only in the answer to a change that asked for a new one, because the server keeps no copy it could show later
}

/** POST /api/admin/event loads an event from The Blue Alliance and makes it the active one. */
export interface LoadEvent {
  key: string;
}
/** PUT /api/admin/event: teams and matches typed by hand. They survive the next load. It does not change which event is active. */
export interface TypeEvent {
  key: string;
  name: string;
  starts: string;
  ends: string;
  practice?: boolean;
  teams: { number: string; name: string }[];
  matches: { key: string; time: number | null; red: string[]; blue: string[] }[];
}
/** PUT /api/admin/settings */
export interface ChangeSettings {
  event?: string; // key of the active event
  teamCode?: "new"; // makes a new code; phones that joined stay joined
  seats?: Partial<Record<Seat, string>>;
  exportKey?: "new" | "off"; // for /export/match.csv?event=KEY&key=..., which needs no sign-in and leaves out the scouts' names
}
/** DELETE /api/admin/devices/:id takes away a phone, an admin device or a link nobody has opened. */

/**
 * GET /api/admin/aside/:id: an upload set aside, as a file, byte for byte as it was sent.
 * PUT /api/admin/aside: somebody has looked at all of them up to this one, so they leave the list. The server keeps them.
 */
export interface LookedAside {
  upTo: number;
}

/** POST /api/admin/invites */
export interface Invite {
  name: string;
}
export interface InviteLink {
  link: string; // https://.../open#INVITE, works once, for three days. The part after # is never sent to a server by itself
}

/**
 * POST /api/admin/designs/:slug/try and /publish. try changes nothing and answers what publish would do.
 * same lists the rewordings a person has confirmed, with the words they saw.
 */
export interface Publish {
  doc: Doc;
  base: string | null; // id of the version this was made from; refused when somebody published in between
  same: { key: string; now: string }[];
  note: string;
}
export interface PublishPreview {
  stops: string[]; // sentences; empty when it can go live
  asks: { key: string; was: string; now: string; option: boolean; answers: number }[];
  changes: { what: string; about: string; data: string }[];
  number: number; // the version it would become
}
/* publish answers with the new Version, or with an ApiError that says what stops it. */

/**
 * GET /api/admin/designs/:slug: the live document, to save as a file and publish again, and every version so far.
 * With ?version=ID the document is the one of that version. Published again, it takes the place of the live one.
 */
export interface DesignFile {
  slug: string;
  base: string | null; // id of the live version, for Publish.base; null when nothing is live
  doc: Doc; // the live one, or the newest when nothing is live, or the one that was asked for
  versions: { id: string; number: number; note: string; by: string; at: string }[]; // newest first
}

/** PUT /api/admin/designs/:slug takes a form off the phones or puts it back. Its reports stay, and those that still come are accepted. */
export interface PutAway {
  isAway: boolean;
}

/** PUT /api/admin/fixes/:id: a correction beside a report. Sent again with undone it is taken back. The answer is the Fix. */
export type SendFix = Omit<Fix, "by" | "at">;
