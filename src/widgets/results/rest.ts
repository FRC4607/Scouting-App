import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "rest",
  name: "Everything else",
  hint: "All questions that have no tile of their own on this page. A new question shows up here by itself",
  icon: "list",
  kind: null,
  on: ["team"],
  minWidth: 240,
  settings: [],
});
