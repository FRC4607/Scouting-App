import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "ranking",
  name: "Team ranking",
  hint: "First, second and third robot of an alliance, ties allowed",
  icon: "rank",
  kind: "ranking",
  on: ["form"],
  minWidth: 300,
  settings: [{ id: "side", label: "Alliance", is: "pick", start: "red", from: ["red", "blue"], effect: "fixed" }],
  sample: () => ({ "9971": { place: 1 }, "9972": { place: 1 }, "9973": { place: 3, out: true } }),
});
