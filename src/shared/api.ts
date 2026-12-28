// Every address the app calls, with what it sends and what comes back.
import type { Sent } from "./draft.ts";
import type { About, Answers, Asked, Doc, EventAnalysis, EventInfo, Fix, FormDoc, Item, Report, Seat, Version } from "./types.ts";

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
  adminUntil: string | null; // for a shared tablet that is an admin only for a while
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
  away: Design[]; // taken off the phones. Nobody can begin one, but result screens still show what was asked there
  event: EventInfo | null;
  seats: Partial<Record<Seat, string>>; // who watches which robot, first names
  reported: Record<string, string[]>; // by id of a form: what has a report at this event, from any phone: "qm14 red2", "qm14" or "9971"
  me: Me;
  ourTeam?: string; // e.g. "4607", for highlighting our matches in Match Planner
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
/** A report that somebody has begun on this phone and not saved, or a correction of one. */
export type Begun = Omit<Held, "revision" | "hash" | "version">;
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
  versions: string[]; // design versions this phone holds
  reports: Held[];
  photos: HeldPhoto[];
  begun: Begun[];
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

/* ---------- results ---------- */

/** One report as results use it: with every correction, and without the answers that do not fit. */
export interface Row {
  id: string;
  number: number; // from the event; whatever changes gets a higher one
  counted: boolean; // false: it does not count any more, and a phone that has it forgets it
  form: string; // design id
  match: string | null;
  team: string | null;
  seat: Seat | null;
  scout: string; // empty for everybody who is not an admin
  outcome: Report["outcome"];
  answers: Answers; // null also when the answer did not fit
  savedAt: string; // by the clock of the server
}

/**
 * GET /api/results?event=KEY&after=N: every report of the event that is new or has changed since number N, from all phones.
 * A phone keeps them, so results can be read without signal.
 */
export interface NewResults {
  rows: Row[];
  upTo: number; // for after, the next time
  held: (Omit<Begun, "id" | "event"> & { name: string; begun: boolean })[]; // on some phone and not here yet. begun: it is not even saved there
  phones: Pick<Device, "name" | "waiting" | "unfinished" | "seenAt">[]; // only for admins, and so is every name
  analysis?: EventAnalysis; // TBA COPR/OPR/prior + Statbotics EPA when present and newer than what this phone holds
}

/* ---------- admins only ---------- */

/** POST /api/admin/open: a personal link works once and makes this phone or laptop an admin device. The answer is Me, with the cookie. */
export interface OpenInvite {
  invite: string;
  installation: string;
  name: string;
  sameName?: boolean; // as in Join
}

export interface Device {
  id: string;
  name: string;
  admin: boolean;
  adminUntil: string | null; // as in Me
  app: string | null; // build of the app it runs
  seenAt: string | null;
  joinedAt: string | null; // null: an admin link nobody has opened yet
  waiting: number; // reports and photos it still held at the last contact
  unfinished: number; // so many has somebody begun on it and not saved
}

/** GET /api/admin/status: everything the Setup screen shows. Every address below that changes the setup answers with the new Status. */
export interface Status {
  teamCode: string;
  ourTeam?: string; // e.g. "4607", for Match Planner
  event: EventInfo | null;
  loaded: boolean; // this event came from The Blue Alliance, so it can be loaded again
  events: { key: string; name: string; starts: string; ends: string; practice: boolean }[];
  seats: Partial<Record<Seat, string>>;
  devices: Device[];
  designs: {
    slug: string;
    kind: Doc["kind"];
    title: string;
    live: { number: number; by: string; at: string } | null; // null: it was never published, or only came back from a phone
    versions: number;
    hasNewer: boolean; // a phone has brought back a version that is newer than the live one
    isAway: boolean; // no phone offers it, also when it was never published
    changes: number; // made in the editor and not published yet
    draft: { by: string; at: string } | null; // who has made the last one of these, and when
    about: About | "event" | null; // what one report or one screen is about; null for the look
    gaps: number; // tiles of a live result screen about a question that no form on the phones asks
  }[];
  /** When forms, screens, the look, the event or its schedule have changed last. Whoever was silent since then still has the old ones. */
  changedAt: string | null;
  aside: { id: number; what: string; why: string; at: string }[]; // uploads nobody has looked at yet, the newest first
  backup: { at: string | null; copiedAt: string | null; problem: string | null } | null; // null in development, which makes none
  tables: { problem: string | null }; // the views for outside tools
  tba: boolean; // a key for The Blue Alliance is set
  links: boolean; // there are links to the tables that work without signing in
  exportKey?: string; // only in the answer to a change that asked for a new one, because the server keeps no copy it could show later
  odd: number; // reports of the active event that a person should look at, see ReportLine
  /** Reports that were saved since the active event has begun and lie in this other one, because a phone did not know better. */
  strays: { event: string; count: number } | null;
  canStore: boolean; // false: the server can read but not write, for example because its disk is full
  room: number | null; // free bytes where the photos lie; null when the server cannot tell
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
  ourTeam?: string; // team number for Match Planner, e.g. "4607"
  teamCode?: "new"; // makes a new code; phones that joined stay joined
  seats?: Partial<Record<Seat, string>>;
  exportKey?: "new" | "off"; // for /export/match.csv?event=KEY&key=..., which needs no sign-in and leaves out the scouts' names
}
/** DELETE /api/admin/devices/:id takes away a phone, an admin device or a link nobody has opened. */
/**
 * PUT /api/admin/devices/:id gives a shared tablet the rights of an admin for LENT_HOURS, or takes them back. Nobody can invite admins with them.
 * POST /api/leave: the tablet itself gives them back. The answer is Me.
 */
export interface Lend {
  lend: boolean;
}
export const LENT_HOURS = 2;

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

/** POST /api/admin/designs/:slug/publish. The answer is the new Version, or a sentence that says what stops it. */
export interface Publish {
  doc: Doc;
  base: string | null; // id of the version this was made from; refused when somebody published in between
  design?: string; // its id, as in SendEdits
  same: { key: string; now: string }[]; // new words that a person says still mean the same, exactly as this person has seen them
  note: string;
  edits?: string[]; // ids of the changes in the draft that doc has in it. They leave the draft, and all others stay
}
/**
 * GET /api/admin/designs/:slug: everything the editor needs. With ?version=ID the document is the one of that version.
 */
export interface DesignFile {
  id: string;
  slug: string;
  base: string | null; // id of the live version, for Publish.base; null when nothing is live
  doc: Doc; // the live one, or the newest when nothing is live, or the one that was asked for; empty when it was never published
  versions: { id: string; number: number; note: string; by: string; at: string }[]; // newest first
  edits: Made[]; // the draft: what comes on top of doc
  asked: Asked[]; // every question it has ever asked; for a result screen those of all forms
  known: Item[]; // every question it has ever had, each as it was last. What the draft does not have can be brought back
  saved: Record<string, number>; // how many reports answered it: by id of the question, and by "question/option"
}

/** A change that is not published yet. */
export interface Made {
  edit: Sent;
  by: string;
  at: string;
}
/**
 * POST /api/admin/designs/:slug/edits adds changes to the draft, in this order. What the server has already counts once.
 * An empty list only asks what others have changed. The answer is Draft.
 */
export interface SendEdits {
  edits: Sent[]; // AT_ONCE at most
  design?: string; // its id. When the short name belongs to another one by now, the answer is 404 and nothing is added
  known?: string; // id of the last change in the draft as this editor has it
}
export const AT_ONCE = 500;
export interface Draft {
  base: string | null; // as in DesignFile. When it is another one, somebody has published
  edits: Made[] | null; // all of them, in the order that counts. null: still the ones that the editor knows
}

/**
 * POST /api/admin/designs begins a new form or result screen as a draft. No phone sees it before it is published. The server makes its short name
 * from the title and gives it back. DELETE /api/admin/designs/:slug throws one away that was never published, and answers with the new Status.
 */
export interface NewDesign {
  doc: Doc;
}
export interface Named {
  slug: string;
}

/**
 * PUT /api/admin/designs/:slug takes a form or a result screen off the phones or puts it back, or moves it up by one place in its list. Reports
 * stay, and those that still come are accepted. Start scouting opens the first form about a robot, and Results the first screen about all teams.
 */
export interface ChangeDesign {
  isAway?: boolean;
  up?: true;
}

/** GET /api/admin/reports?event=KEY: every report of an event, also those that do not count, the newest first. */
export interface ReportLine {
  id: string;
  form: string; // design id
  match: string | null; // this and all others with every correction
  team: string | null;
  seat: Seat | null;
  scout: string;
  outcome: Report["outcome"];
  savedAt: string; // by the clock of the server
  savedIn: string; // key of the event the scout has saved it in, before any correction
  counted: boolean;
  takenBack: boolean; // by its scout
  fixes: number; // so many things about it are corrected now. Whether it counts is one of them
  unfit: number; // answers that do not fit and count as left empty
  asks: number; // corrections that the scout has contradicted since, so a person has to choose
}

/** GET /api/admin/reports/:id: everything that is known about one report. */
export interface ReportFile {
  sent: Report; // exactly as the scout saved it last
  now: Report; // with every correction
  savedAt: string; // when the scout has saved it last, by the clock of the server
  version: Version<FormDoc> | null; // the form it was filled in with, or the live one when the server has lost that. null: neither is here
  counted: boolean;
  problems: Record<string, string>; // a sentence for each answer that does not fit, by question id
  asks: string[]; // ids of the corrections in question
  fixes: Fix[]; // also those that were undone, in the order they came
  earlier: Report[]; // what the scout had saved before, the oldest first
}

/** PUT /api/admin/fixes/:id: a correction beside a report. Sent again with undone it is taken back. The answer is the Fix. */
export type SendFix = Omit<Fix, "by" | "at">;
