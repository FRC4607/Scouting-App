import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "note",
  name: "Note",
  hint: "Instructions scouts can read",
  icon: "note",
  kind: null,
  minWidth: 260,
  settings: [],
});
