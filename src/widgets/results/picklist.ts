import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "picklist",
  name: "Picklist",
  hint: "Teams ranked by blended TBA COPR, Statbotics EPA and scout reports, with alliance-selection cross-off",
  icon: "list",
  kind: null,
  on: ["event"],
  minWidth: 280,
  settings: [
    { id: "fouls", label: "Show fouls and DPR", is: "yesno", start: true, effect: "look" },
  ],
});
