import { defineWidget, HOW } from "../widget.ts";

export default defineWidget({
  type: "table",
  name: "Team table",
  hint: "One line for every team. A tap on the title of a column sorts it",
  icon: "table",
  kind: null,
  on: ["event"],
  minWidth: 280,
  settings: [
    {
      id: "questions", label: "Columns", is: "questions", start: null, kinds: ["number", "yesno", "choice", "ranking"], most: 12,
      all: "The first five of the match form", effect: "look",
    },
    HOW,
  ],
});
