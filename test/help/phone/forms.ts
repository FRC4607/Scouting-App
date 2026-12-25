// Two small forms and an event for the tests of the phone. They do not change when the team changes its own forms.
import type { EventInfo, FormDoc } from "../../../src/shared/types.ts";

export const matchForm: FormDoc = {
  kind: "form", title: "Match", about: "robot",
  pages: [
    { id: "p_play", title: "Match", big: true, items: [
      { id: "q_auto", type: "counter", label: "Auto cycles", width: "full", set: {} },
      { id: "q_teleop", type: "counter", label: "Teleop cycles", width: "full", set: {} },
      { id: "q_broke", type: "yesno", label: "Broke down?", width: "full", set: {} },
    ] },
    { id: "p_finish", title: "Finish", items: [
      { id: "q_driver", type: "rating", label: "Driver rank", width: "full", set: { extra: "Can’t tell" } },
      { id: "q_comments", type: "text", label: "Comments", width: "full", set: {} },
    ] },
  ],
};

export const pitForm: FormDoc = {
  kind: "form", title: "Pit", about: "team",
  pages: [
    { id: "p_robot", title: "Robot", items: [
      { id: "q_height", type: "number", label: "Robot height", width: "half", set: { unit: "in" } },
      { id: "q_front", type: "photo", label: "Front", width: "full", set: {} },
    ] },
    { id: "p_parts", title: "Parts", items: [
      { id: "q_shooter", type: "photo", label: "Shooter", width: "full", set: {} },
      { id: "q_intake", type: "photo", label: "Intake", width: "full", set: {} },
      { id: "q_notes", type: "text", label: "Notes", width: "full", set: {} },
    ] },
  ],
};

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** Runs today and has 40 matches with 18 teams. */
export function eventNow(key = "2027test"): EventInfo {
  const teams = Array.from({ length: 18 }, (_, i) => ({ number: String(9971 + i), name: "Team " + (9971 + i) }));
  const team = (n: number) => teams[n % 18]!.number;
  const matches = Array.from({ length: 40 }, (_, i) => {
    const [a, b, c, d, e, f] = [0, 1, 2, 3, 4, 5].map(seat => team(i * 6 + seat)) as [string, string, string, string, string, string];
    return { key: "qm" + (i + 1), time: null, red: [a, b, c], blue: [d, e, f] };
  });
  return { key, name: "Test event", starts: day(-1), ends: day(1), practice: false, teams, matches, updatedAt: null };
}
