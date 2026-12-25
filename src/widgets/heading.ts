import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "heading",
  name: "Heading",
  hint: "A title above what follows",
  icon: "heading",
  kind: null,
  on: ["form", "team", "event"],
  bare: true,
  minWidth: 260,
  settings: [],
});
