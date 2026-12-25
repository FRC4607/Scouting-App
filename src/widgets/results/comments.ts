import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "comments",
  name: "Comments",
  hint: "What scouts have written",
  icon: "note",
  kind: null,
  on: ["team", "event"],
  minWidth: 240,
  settings: [
    { id: "question", label: "Question", is: "question", start: null, kinds: ["text"], all: "All comments", effect: "look" },
    { id: "most", label: "How many", is: "number", start: 5, min: 1, max: 50, effect: "look" },
  ],
});
