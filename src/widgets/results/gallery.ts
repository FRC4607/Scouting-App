import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "gallery",
  name: "Photos",
  hint: "Photos of a robot from the pits",
  icon: "image",
  kind: null,
  on: ["team"],
  minWidth: 200,
  settings: [{ id: "question", label: "Question", is: "question", start: null, kinds: ["photos"], all: "All photos", effect: "look" }],
});
