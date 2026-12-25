// Every widget in every state, for the gallery and its tests.
import type { Answer, Answers, Item } from "../../../../src/shared/types.ts";
import { choice, forms, half, LONG, LOST, makeAround, PHOTOS, question, type AroundMatch } from "../../samples.ts";

export interface Example {
  name: string;
  items: Item[];
  answers?: Answers;
  readonly?: boolean;
  want?: boolean; // the scout tried to save, and every question is required
  big?: boolean;
  over?: boolean; // as in the editor, with a handle over every question
  around?: AroundMatch;
  start?: (place: HTMLElement) => void; // brings the example into a state only a person can reach
}
interface Section {
  id: string;
  title: string;
  examples: Example[];
}

/** One question with its answer. */
const one = (name: string, item: Item, answer: Answer = null, more: Partial<Example> = {}): Example =>
  ({ name, items: [item], answers: { [item.id]: answer }, ...more });

const takePicture = (place: HTMLElement) => {
  const input = place.querySelector<HTMLInputElement>("input[type=file]")!, files = new DataTransfer();
  const grey = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><path fill="#7d858c" d="M0 0h4v3H0z"/></svg>';
  files.items.add(new File([grey], "robot.svg", { type: "image/svg+xml" }));
  input.files = files.files;
  input.dispatchEvent(new Event("change"));
};
const neverReady = () => new Promise<string>(() => {});
const noRoom = async () => {
  throw new Error("This phone has no room for more photos. Delete something and take it again.");
};

declare global {
  interface Window {
    damaged: { toString(): string; valueOf(): number }; // a test repairs it
  }
}
const fail = (): never => {
  throw new Error("A damaged setting");
};
/** No widget can draw this setting. It stands for whatever can go wrong in one. */
window.damaged = { toString: fail, valueOf: fail };

const RANK = { low: "Worst", high: "Best", extra: "Can’t tell" };
const BRANDS = ["MK", "Duracell", "Interstate", "Mighty Max", "Power Sonic", "Other"];
const COMMENT = "Fast cycles, clean driving.\nJammed once near the end and cleared it alone.\nWatch the left side.";

export const sections: Section[] = [
  {
    id: "counter", title: "Counter",
    examples: [
      one("Start", question("counter", "Auto cycles"), 0),
      one("With a second button", question("counter", "Teleop cycles", { jump: 5 }), 12),
      one("At its highest value", question("counter", "Climbs", { max: 3, jump: 2 }), 3),
      one("Nobody tapped it and no answer is wanted", question("counter", "Passes", { untapped: "No answer" })),
      {
        name: "Two side by side, where there is room",
        items: [half("counter", "Auto high", { jump: 5 }), half("counter", "Auto low")],
        answers: { q_counter_auto_high: 128, q_counter_auto_low: 0 },
      },
      one("Long words", question("counter", LONG, {}, { help: "Count every piece, also the ones it picks up again" }), 2),
    ],
  },
  {
    id: "rating", title: "Rating",
    examples: [
      one("Empty", question("rating", "Driver rank", RANK)),
      one("Answered", question("rating", "Driver rank", RANK), 4),
      one("The extra button", question("rating", "Defense rank", { ...RANK, extra: "No defense" }), "na"),
      one("Only numbers", question("rating", "Speed", { low: "", high: "" }), 1),
      one("Long words", question("rating", "Teamwork", {
        low: "Gets in the way of its partners", high: "Makes both partners better", extra: "Did not see enough of it",
      })),
    ],
  },
  {
    id: "yesno", title: "Yes or no",
    examples: [
      one("Empty", question("yesno", "Can go over the bump?")),
      one("Yes", question("yesno", "Can go under the trench?"), true),
      one("No", question("yesno", "Spare parts", {}, { help: "At least one motor and one battery" }), false),
      {
        name: "Two side by side", items: [half("yesno", "Climbs"), half("yesno", "Plays defense")],
        answers: { q_yesno_climbs: true, q_yesno_plays_defense: false },
      },
      one("Long words", question("yesno", LONG, {}, { required: true })),
    ],
  },
  {
    id: "choice", title: "Choice",
    examples: [
      one("Empty", choice("Programming language", ["Java", "C++", "Python", "LabVIEW"])),
      one("One of six", choice("Battery brand", BRANDS), "o_mk"),
      one("Several", choice("Where does it score?", ["Left", "Middle", "Right", "Far side"], { many: true, extra: "Not sure" }), [
        "o_left", "o_right",
      ]),
      one("The extra button", choice("Shooter type", ["Fixed flywheel", "Turret flywheel"], { extra: "Not sure" }), "na"),
      one("Long words", choice("How does it line up?", [LONG, "It drives there and stops"])),
      one("Forty options", choice("Where does it start?", Array.from({ length: 40 }, (_, n) => "Place " + (n + 1)), { many: true }), ["o_place_7", "o_place_40"]),
    ],
  },
  {
    id: "number", title: "Number",
    examples: [
      {
        name: "Empty, with and without a unit",
        items: [half("number", "Robot height", { unit: "in" }), half("number", "Batteries", { whole: true })],
      },
      one("Answered", question("number", "Feed rate", { unit: "fuel per second" }), 7.5),
      {
        name: "Long units", items: [half("number", "Hopper speed", { unit: "fuel per second" }), half("number", "Intake speed", { unit: LONG.slice(0, 80) })],
        answers: { q_number_hopper_speed: 12.5, q_number_intake_speed: 7 },
      },
      one("Not a number", question("number", "Hopper size", { unit: "fuel" }), "about 20"),
      one("Does not fit", question("number", "Weight", { unit: "lb", max: 135 }), 160),
    ],
  },
  {
    id: "text", title: "Text",
    examples: [
      one("Empty", question("text", "Battery condition", { lines: true, example: "Age, wear, replacement status" })),
      one("One line", question("text", "Other brand", { lines: false, example: "Only if the brand is Other" })),
      one("One line with a long answer", question("text", "Strategy", { lines: false }), LONG),
      one("Answered", question("text", "Comments", { lines: true }), COMMENT),
    ],
  },
  {
    id: "photo", title: "Photo",
    examples: [
      {
        name: "Empty and answered",
        items: [half("photo", "Whole robot", { most: 3 }, { required: true }), half("photo", "Drivetrain", { most: 3 })],
        answers: { q_photo_drivetrain: [PHOTOS[0]!] },
      },
      {
        name: "Three beside none", items: [half("photo", "Battery", { most: 3 }), half("photo", "Wiring", { most: 3 })],
        answers: { q_photo_battery: PHOTOS },
      },
      one("Full", question("photo", "Shooter", { most: 3 }), PHOTOS),
      one("About to be removed", half("photo", "Hopper"), [PHOTOS[1]!], { start: place => place.querySelector<HTMLElement>(".remove")!.click() }),
      one("Still being made smaller", half("photo", "Intake"), null, { around: makeAround([], [], neverReady), start: takePicture }),
      one("Refused", half("photo", "Bumpers"), null, { around: makeAround([], [], noRoom), start: takePicture }),
      one("Lost", half("photo", "Climber"), [LOST]),
    ],
  },
  {
    id: "ranking", title: "Team ranking",
    examples: [
      one("Empty", question("ranking", "Red alliance", { side: "red" })),
      one("A tie and a robot that broke down", question("ranking", "Blue alliance", { side: "blue" }), {
        9974: { place: 1 }, 9980: { place: 1 }, "9980B": { place: 3, out: true },
      }),
      one("No match", question("ranking", "Red alliance, no match", { side: "red" }), null, { around: makeAround([], []) }),
    ],
  },
  {
    id: "words", title: "Heading and note",
    examples: [
      {
        name: "Above a question",
        items: [
          question("heading", "Drivetrain"),
          question("note", "Ask before you touch the robot.", {}, { help: "They may be working on it." }),
          question("yesno", "Swerve"),
        ],
      },
    ],
  },
  {
    id: "states", title: "Required, empty and read only",
    examples: [
      {
        name: "After Save, with required answers missing", want: true,
        items: [
          half("counter", "Fouls", { untapped: "No answer" }, { required: true }),
          question("rating", "Drive", { low: "Worst", high: "Best" }, { required: true }),
          question("yesno", "Climbed", {}, { required: true, help: "Off the ground at the end" }),
          half("photo", "Bumpers", { most: 1 }, { required: true }),
        ],
      },
      {
        name: "Read only", readonly: true,
        items: [
          half("counter", "Cycles", { jump: 5 }),
          half("number", "Height", { unit: "in" }),
          question("yesno", "Defense"),
          question("rating", "Driver", RANK),
          choice("Drive", ["Swerve", "Tank"]),
          question("text", "Notes", { lines: true }),
          question("photo", "Robot", { most: 3 }), // there is room for one more, and still nobody is told to take it
          question("ranking", "Red", { side: "red" }),
        ],
        answers: {
          q_counter_cycles: 9, q_number_height: 28.5, q_yesno_defense: true, q_rating_driver: 4, q_choice_drive: "o_swerve",
          q_text_notes: "Quick on the left side", q_photo_robot: PHOTOS.slice(0, 2),
          q_ranking_red: { 9971: { place: 1 }, 9972: { place: 2 }, 9973: { place: 3, out: true } },
        },
      },
    ],
  },
  {
    id: "broken", title: "Cannot be shown",
    examples: [
      {
        name: "Two of four",
        items: [
          question("yesno", "Tips over"),
          question("counter", "Penalties", { max: window.damaged }),
          question("heading", "Pneumatics", {}, { help: window.damaged as unknown as string }),
          question("counter", "Restarts"),
        ],
        answers: { q_counter_penalties: null },
      },
    ],
  },
  {
    id: "over", title: "In the editor",
    examples: [
      {
        name: "Handles over a page", over: true,
        items: [
          half("counter", "Deliveries"), half("yesno", "Stalls"), question("rating", "Agility"), choice("Bumper color", ["Red", "Blue"]),
          question("text", "Remarks"), half("photo", "Gearbox"), question("ranking", "Red alliance in the editor", { side: "red" }),
        ],
      },
    ],
  },
  {
    id: "widths", title: "Widths",
    examples: [
      {
        name: "Quarter, third and half get wider when they have to",
        items: [
          ...["A", "B", "C", "D"].map(label => question("counter", "Quarter " + label, {}, { width: "quarter" })),
          ...["A", "B", "C"].map(label => question("number", "Third " + label, {}, { width: "third" })),
          ...["A", "B"].map(label => half("rating", "Half " + label)),
        ],
      },
    ],
  },
];

/** Pages with big buttons. The gallery shows each in a frame of its own. */
export const bigPages: Example[] = [
  { name: "Three", big: true, items: forms.match.doc.pages[0]!.items },
  {
    name: "Different widths", big: true,
    items: [question("counter", "Auto cycles"), half("counter", "Left"), half("counter", "Right"), question("yesno", "Broke down?")],
    answers: { q_counter_auto_cycles: 14, q_counter_left: 3, q_counter_right: 108, q_yesno_broke_down_: true },
  },
  {
    name: "Highest value, no answer and still empty", big: true, want: true,
    items: [question("counter", "Climbs", { max: 3 }), question("counter", "Passes", { untapped: "No answer" })],
    answers: { q_counter_climbs: 3, q_counter_passes: null },
  },
  {
    name: "Read only", big: true, readonly: true, items: [question("counter", "Teleop cycles"), question("yesno", "Broke down?")],
    answers: { q_counter_teleop_cycles: 7, q_yesno_broke_down_: true },
  },
  {
    name: "One cannot be shown", big: true,
    items: [question("counter", "Pickups"), question("counter", "Penalties", { max: window.damaged }), question("yesno", "Lost a bumper?")],
    answers: { q_counter_penalties: null },
  },
  { name: "Handles over big buttons", big: true, over: true, items: [question("counter", "Deliveries"), half("counter", "Drops"), half("yesno", "Stalls")] },
];
