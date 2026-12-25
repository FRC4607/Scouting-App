import { defineWidget, HOW } from "../widget.ts";

export default defineWidget({
  type: "bars",
  name: "Compare teams",
  hint: "The first teams for one question. On a team page that team stands out",
  icon: "bars",
  kind: null,
  on: ["team", "event"],
  minWidth: 240,
  settings: [
    { id: "question", label: "Question", is: "question", start: null, kinds: ["number", "yesno", "ranking"], effect: "look" },
    HOW,
    { id: "worst", label: "Lowest first", help: "For what is better when it is low, such as fouls", is: "yesno", start: false, effect: "look" },
    { id: "most", label: "How many teams", is: "number", start: 5, min: 2, max: 100, effect: "look" },
  ],
});
