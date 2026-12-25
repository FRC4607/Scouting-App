import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "coverage",
  name: "Reports by match",
  hint: "For every match and robot: is the report in, on a phone, or missing?",
  icon: "grid",
  kind: null,
  on: ["event"],
  minWidth: 280,
  settings: [],
});
