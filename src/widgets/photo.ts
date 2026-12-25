import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "photo",
  name: "Photo",
  hint: "Pictures of one named part of the robot",
  icon: "camera",
  kind: "photos",
  on: ["form"],
  minWidth: 140,
  settings: [{ id: "most", label: "Most photos", is: "number", start: 3, min: 1, max: 10, effect: "new" }],
  sample: () => ["00000000-0000-4000-8000-000000000000"],
  check: (ids, item) => (ids.length > item.set.most ? "Keep " + item.set.most + " or fewer" : null),
});
