import type { Question } from "../../shared/results.ts";
import type { Kind } from "../../shared/types.ts";
import { defineWidget, HOW } from "../widget.ts";

const kinds: Kind[] = ["number", "yesno", "choice", "ranking"];
/** Its columns as long as nobody has picked any. The Publish sheet asks for them too, because they change with the form. */
export function firstColumns(questions: Question[]): Question[] {
  const form = questions.find(({ about }) => about === "robot")?.form;
  return questions.filter(q => q.form === form && q.until === null && kinds.includes(q.kind)).slice(0, 5);
}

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
      id: "questions", label: "Columns", is: "questions", start: null, kinds, most: 12,
      all: "The first five of the match form", effect: "look",
    },
    HOW,
  ],
});
