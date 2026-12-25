import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "yesno",
  name: "Yes or no",
  hint: "One question with two answers",
  icon: "toggle",
  kind: "yesno",
  minWidth: 156,
  big: true,
  line: true,
  settings: [],
  sample: () => true,
});
