// Looks, teams, questions and forms for tests. Teams are made up. The states of each widget are in widgets/page/examples.ts.
import type { Around } from "../../src/app/form/around.ts";
import dunes from "../../src/server/start/look.json" with { type: "json" };
import match from "../../src/server/start/match.json" with { type: "json" };
import pit from "../../src/server/start/pit.json" with { type: "json" };
import ranking from "../../src/server/start/ranking.json" with { type: "json" };
import { uuid } from "../../src/shared/text.ts";
import type { Answers, FormDoc, Item, LookDoc, Option, Seat } from "../../src/shared/types.ts";

/* ---------- looks ---------- */

export type LookName = "dunes" | "hex" | "sunlight";
export const looks: Record<LookName, LookDoc> = {
  dunes: dunes as LookDoc,
  hex: {
    kind: "look", app: "Scouting", logo: "", preset: "hex", ground: "#171717", panel: "#262626", ink: "#ffffff",
    soft: "#bdbdbd", line: "#444444", accent: "#ffffff", radius: 2, size: "normal", edge: 1,
  },
  sunlight: {
    kind: "look", app: "Scouting", logo: "", preset: "sunlight", ground: "#ffffff", panel: "#ffffff", ink: "#000000",
    soft: "#2e2e2e", line: "#000000", accent: "#ffd60a", radius: 6, size: "large", edge: 2,
  },
};

/* ---------- teams and pictures ---------- */

const teams: Record<string, string> = {
  9971: "Gear Grinders", 9972: "Iron Moose", 9973: "Voltage Vikings", 9974: "Prairie Bots", 9980: "Bolt Brigade", "9980B": "Bolt Brigade B",
};

/** A drawn robot, so the gallery needs no picture file. */
const robot = (bumper: string) => "data:image/svg+xml," + encodeURIComponent(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">
    <path fill="#cfd2d2" d="M0 0h160v120H0z"/>
    <path fill="#a7abaa" d="M0 84h160v36H0z"/>
    <path fill="#8f9499" d="M44 82V34h44l22 14v34z"/>
    <path fill="#5f666c" d="M88 34l22 14v34H88z"/>
    <path fill="${bumper}" d="M30 74h98v17H30z"/>
    <path fill="#ffffff" d="M60 78h36v9H60z"/>
    <circle cx="48" cy="96" r="8" fill="#26292c"/>
    <circle cx="108" cy="96" r="8" fill="#26292c"/>
  </svg>`);
export const PHOTOS = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
export const LOST = "99999999-9999-4999-8999-999999999999";

declare global {
  interface Window {
    heldPhotos?: PromiseWithResolvers<void>; // a test holds the photos back until it has looked
  }
}

/** Makes a picture smaller and gives its id. */
type Shrink = (file: Blob, question: string) => Promise<string>;
export type AroundMatch = Omit<Around, "keep"> & { shrink: Shrink };

/** What the form screen promises to a photo question: the pictures get into the answer one after the other, in the order they were taken. */
export function aroundWith(answers: Answers, { shrink, ...others }: AroundMatch): Around {
  let turn: Promise<unknown> = Promise.resolve();
  const add = async (file: Blob, question: string) => {
    const id = await shrink(file, question), before = answers[question];
    answers[question] = [...(Array.isArray(before) ? before : []), id];
  };
  return {
    ...others,
    keep(file, question) {
      const mine = turn.then(() => add(file, question));
      turn = mine.catch(() => {});
      return mine;
    },
  };
}

/** What a screen knows about a match, without a phone behind it. */
export function makeAround(red: string[], blue: string[], shrink?: Shrink): AroundMatch {
  const pictures = new Map(PHOTOS.map((id, n) => [id, robot(n % 2 ? "#0b5cad" : "#c4161c")]));
  return {
    red,
    blue,
    teamName: team => teams[team] ?? "",
    async shrink(file, question) {
      if (shrink) return shrink(file, question);
      await new Promise(done => setTimeout(done, 100));
      await window.heldPhotos?.promise;
      const id = uuid();
      pictures.set(id, URL.createObjectURL(file));
      return id;
    },
    picture: async id => pictures.get(id) ?? null,
  };
}
export const inMatch = makeAround(["9971", "9972", "9973"], ["9974", "9980", "9980B"]);

/* ---------- questions ---------- */

export const LONG = "Did the robot drop any game pieces while it was crossing the middle of the field during the first fifteen seconds?";

const plain = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40);

/** The id is made from the words, so that tests can name it: "q_counter_auto_cycles". */
export const question = (type: string, label: string, set: Item["set"] = {}, more: Partial<Item> = {}): Item =>
  ({ id: "q_" + type + "_" + plain(label), type, label, width: "full", set, ...more });
export const half = (type: string, label: string, set: Item["set"] = {}, more: Partial<Item> = {}): Item =>
  question(type, label, set, { width: "half", ...more });
export const choice = (label: string, options: string[], set: Item["set"] = {}): Item =>
  question("choice", label, set, { options: options.map((words): Option => ({ id: "o_" + plain(words), label: words })) });

/* ---------- whole forms ---------- */

const withFinish = (items: Item[]): FormDoc => ({
  kind: "form", title: "Match", about: "robot",
  pages: [
    { id: "p_big", title: "Match", big: true, items },
    { id: "p_finish", title: "Finish", items: [question("text", "Comments", { lines: true })] },
  ],
});
const counters = (...labels: string[]) => labels.map(label => question("counter", label));
const longLabels = [1, 2, 3, 4, 5, 6, 7, 8].map(n => question(n % 4 ? "counter" : "yesno", n + " " + LONG));
const brokeDown = question("yesno", "Broke down?", {}, { help: "Disabled, stuck, lost power or broken" });
const HELP = "Count it when at least half of the robot is over the line, also when it was pushed there by another robot. "
  + "Do not count it when the referee calls a foul for it, or when it rolls back before the next one. Ask the lead scout if you are not sure.";

/** One question for every widget. A new one also needs a press in test/widgets/answers.test.ts. The first page has big buttons. */
const every: FormDoc = {
  kind: "form", title: "Match", about: "robot",
  pages: [
    { id: "p_big", title: "Big", big: true, items: [question("counter", "Big count", { max: 50 }), question("yesno", "Big yes or no")] },
    {
      id: "p_small", title: "Small",
      items: [
        question("counter", "Small count", { jump: 5, max: 50 }),
        question("yesno", "Small yes or no"),
        question("rating", "Rating", { extra: "Can’t tell" }),
        choice("One", ["Left", "Right"], { extra: "Not sure" }),
        choice("Several", ["Up", "Down"], { many: true }),
        question("number", "Number", { unit: "in" }),
        question("text", "Text", { lines: true }),
        question("photo", "Photo", { most: 3 }),
        question("ranking", "Ranking", { side: "red" }),
      ],
    },
  ],
};
const twelvePages: FormDoc = {
  kind: "form", title: "Long pit form", about: "team",
  pages: Array.from({ length: 12 }, (_, n) => ({ id: "p_" + n, title: "Page " + (n + 1), items: [question("text", "Text " + (n + 1), { lines: true })] })),
};

interface Shown {
  doc: FormDoc;
  team: string | null;
  name: string;
  match: string | null;
  seat: Seat | null;
  planned?: string; // the team that the schedule has
}
export type FormName = "match" | "pit" | "ranking" | "five" | "eight" | "eightlong" | "help" | "every" | "pages";
const inSeat = { team: "9980", name: "Bolt Brigade", match: "qm14", seat: "red2" } as const;

export const forms: Record<FormName, Shown> = {
  match: { ...inSeat, doc: match as FormDoc },
  pit: { doc: pit as FormDoc, team: "9974", name: "Prairie Bots", match: null, seat: null },
  ranking: { doc: ranking as FormDoc, team: null, name: "", match: "qm14", seat: null },
  five: { ...inSeat, seat: "blue1", doc: withFinish([...counters("Auto cycles", "Teleop cycles", "Passes", "Fouls"), brokeDown]) },
  eight: {
    ...inSeat,
    doc: withFinish([
      ...counters("Auto cycles", "Teleop cycles", "Auto high", "Auto low", "Passes", "Fouls"),
      question("yesno", "Played defense?"),
      brokeDown,
    ]),
  },
  eightlong: { ...inSeat, seat: "blue3", planned: "9974", doc: withFinish(longLabels) },
  help: { ...inSeat, doc: withFinish([question("counter", "Crossings", {}, { help: HELP }), question("counter", "9 " + LONG, {}, { help: HELP }), brokeDown]) },
  every: { ...inSeat, doc: every },
  pages: { doc: twelvePages, team: "10234B", name: "Bolt Brigade B", match: null, seat: null },
};
