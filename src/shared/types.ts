// What the phones and the server agree on. Nothing in this folder knows Vue or Node.

/* ---------- answers ---------- */

/** The kinds of answer. Checks, columns, averages and exports read the kind, never the widget. */
export type Kind = "number" | "yesno" | "choice" | "text" | "photos" | "ranking";

/** One robot's place in its alliance. 1 is best and ties are allowed. out: it could not play on. */
export interface Rank {
  place: 1 | 2 | 3 | null;
  out?: true;
}
/** By team number. */
export type Ranking = Record<string, Rank>;

/**
 * The value under a question's id in a report.
 * A missing key means "not asked". null means "asked and left empty".
 * NA is the extra button of a rating or a choice, such as "No defense". 0 is a real zero.
 */
export type Answer = number | boolean | string | string[] | Ranking | null;
export type Answers = Record<string, Answer>;
export const NA = "na";

/** What a widget of each kind stores. */
export interface AnswerOf {
  number: number;
  yesno: boolean;
  choice: string | string[];
  text: string;
  photos: string[];
  ranking: Ranking;
}

/* ---------- designs: forms, result pages and the look ---------- */

export type Width = "full" | "half" | "third" | "quarter";

export interface Option {
  id: string; // random and permanent
  label: string;
}

/** One widget on a page: a question, a heading, a note or a result tile. */
export interface Item {
  id: string; // random and permanent; answers hang on it, never on the words
  type: string; // which widget draws it
  label: string;
  width: Width;
  help?: string;
  required?: boolean; // asks once before saving, never blocks a save
  column?: string; // permanent name in tables and exports, given at the first publish
  options?: Option[];
  set: Record<string, any>; // the widget's own settings; checkDoc compares them with the widget's list
}

export interface FormPage {
  id: string;
  title: string;
  big?: boolean; // the whole tile is the button; counters and yes or no only, eight at most
  items: Item[];
}

/** What one report of a form is about: one robot in a match, one team in the pits, or a whole match. */
export type About = "robot" | "team" | "match";

export interface FormDoc {
  kind: "form";
  title: string;
  about: About;
  pages: FormPage[];
}

/** A result screen made of tiles. It shows one team, or all teams of the event. */
export interface PageDoc {
  kind: "page";
  title: string;
  about: "team" | "event";
  items: Item[];
}

/** Name, logo and colors. Alliance red and blue are not part of it. */
export interface LookDoc {
  kind: "look";
  app: string;
  logo: string; // a small picture as a data address, or empty for the standard mark
  preset: string;
  ground: string;
  panel: string;
  ink: string;
  soft: string;
  line: string;
  accent: string;
  radius: number;
  size: "normal" | "large";
  edge: number;
}

export type Doc = FormDoc | PageDoc | LookDoc;

/** A published design. It never changes. The id is random, the number is only for people. */
export interface Version<D extends Doc = Doc> {
  id: string;
  design: string;
  number: number;
  doc: D;
  hash: string; // of the content, so two different forms can never pass for the same
  needs: string[]; // widget types an app must know to draw it
  note: string;
  by: string;
  at: string;
  seal?: string; // made by the server that published it. A phone can only bring back a version whose seal is right
}

/**
 * One row per question ever published, in the order they were first published.
 * It finds the words for old answers and holds what may not change any more.
 */
export interface Asked {
  id: string;
  type: string;
  kind: Kind;
  column: string;
  label: string; // today's words
  extra: string; // words for NA, kept when the extra button is taken off
  words: Record<string, any>; // today's unit, words at the ends and the like
  options: Option[]; // every option ever offered, in today's words
  fixed: Record<string, any>; // settings that are locked since the first publish
  since: number; // number of the version that first asked it
  until: number | null; // last version that asked it, null while it is asked
}

/* ---------- reports ---------- */

export type Seat = "red1" | "red2" | "red3" | "blue1" | "blue2" | "blue3";

/** One filled-in form, exactly as the scout saved it. Its id is made on the phone. */
export interface Report {
  id: string;
  form: string; // design id
  version: string; // version id
  revision: number; // 1 for the first save, one more for each time the scout corrects it
  event: string;
  match: string | null;
  team: string | null; // text, because off-season robots are called 9980B
  seat: Seat | null;
  scout: string;
  outcome: "played" | "no_show";
  takenBack?: true; // by its scout: it is kept and does not count
  answers: Answers;
  untapped: string[]; // questions whose 0 or No nobody touched
  startedAt: string; // the phone's clock, for people to read; it never decides which answer counts
  savedAt: string;
}

/** A correction. It is kept beside the report and never over it. The latest to arrive counts. */
export interface Fix {
  id: string;
  report: string;
  field: FixField;
  value: Answer;
  was: Answer; // what the report said when this was written
  reason: string;
  by: string;
  at: string;
  undone?: boolean;
}
/** "counted" is false when a report is left out of the results. */
export type FixField = FixedPlace | "counted" | `answers.${string}`;
/** What a report says besides its answers, and what can be wrong about it. */
export const PLACES = ["event", "match", "team", "seat", "outcome"] as const;
export type FixedPlace = (typeof PLACES)[number];

/* ---------- events ---------- */

export interface Team {
  number: string;
  name: string;
}
export interface Match {
  key: string; // "qm14", "sf3m1", "f1m2"
  time: number | null; // seconds since 1970, predicted or planned
  red: string[];
  blue: string[];
  score?: { red: number; blue: number };
}
export interface EventInfo {
  key: string;
  name: string;
  starts: string; // "2027-02-20"
  ends: string;
  practice: boolean; // kept out of the tables for outside tools
  teams: Team[];
  matches: Match[]; // in the order they are played
  updatedAt: string | null;
}

/* ---------- external analysis (TBA + Statbotics) ---------- */

/** Per-phase point estimates from TBA COPR or Statbotics EPA. */
export interface PhasePoints {
  auto: number;
  teleop: number;
  endgame: number;
}

/** External TBA and Statbotics metrics for one team at an event. Scouted metrics blend live on-device. */
export interface TeamMetrics {
  copr?: PhasePoints;
  priorCopr?: PhasePoints;
  epa?: PhasePoints;
  fouls?: number;
  priorFouls?: number;
  dpr?: number;
  priorDpr?: number;
  opr?: number;
  /** False when prior events for the season were checked and none had COPR data (first event of the season). */
  hasPrior?: boolean;
}

/** Event-level TBA + Statbotics analysis inputs for Picklist and Match Planner. */
export interface EventAnalysis {
  playedQuals: number;
  totalQuals: number;
  priorsLoaded: boolean;
  teams: Record<string, TeamMetrics>;
  updatedAt: string;
}
