import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "phones",
  name: "Phones with reports",
  hint: "Phones that hold reports, or have been silent for long. Only admins see it",
  icon: "wifioff",
  kind: null,
  on: ["event"],
  minWidth: 240,
  settings: [],
});
