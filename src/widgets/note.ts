import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "note",
  name: "Note",
  hint: "A text for everybody who reads this page",
  icon: "note",
  kind: null,
  on: ["form", "team", "event"],
  bare: true,
  minWidth: 260,
  settings: [],
});
