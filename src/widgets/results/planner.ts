import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "planner",
  name: "Match planner",
  hint: "Side-by-side blue vs red breakdown of every match using blended COPR, EPA and scouting",
  icon: "grid",
  kind: null,
  on: ["event"],
  minWidth: 280,
  settings: [
    { id: "team", label: "Team to follow", help: "Leave empty to use our team number from Setup", is: "text", start: "", effect: "look" },
  ],
});
