import { defineWidget } from "../widget.ts";

export default defineWidget({
  type: "missing",
  name: "Missing reports",
  hint: "Every report that is missing, and where it is",
  icon: "alert",
  kind: null,
  on: ["event"],
  minWidth: 240,
  settings: [],
});
