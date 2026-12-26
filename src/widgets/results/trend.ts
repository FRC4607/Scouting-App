import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "trend",
  name: "Match by match",
  hint: "One bar for every match of a team",
  icon: "stat",
  kind: null,
  on: ["team"],
  minWidth: 200,
  title: question => question + " by match",
  settings: [{ id: "question", label: "Question", is: "question", start: null, kinds: ["number", "yesno", "ranking"], effect: "look" }],
});
