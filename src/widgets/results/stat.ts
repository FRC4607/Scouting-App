import { defineWidget, HOW } from "../widget.ts";

export default defineWidget({
  type: "stat",
  name: "Big number",
  hint: "One question about one team, such as its average",
  icon: "hash",
  kind: null,
  on: ["team"],
  minWidth: 156,
  settings: [
    { id: "question", label: "Question", is: "question", start: null, kinds: ["number", "yesno", "choice", "ranking"], effect: "look" },
    HOW,
  ],
});
