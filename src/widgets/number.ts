import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "number",
  name: "Number",
  hint: "Type a number, with a unit if you like",
  icon: "hash",
  kind: "number",
  on: ["form"],
  minWidth: 140,
  settings: [
    { id: "unit", label: "Unit", help: "For example in, cm or fuel per second", is: "text", start: "", effect: "words" },
    { id: "min", label: "Lowest value", is: "number", start: null, decimals: true, effect: "new" },
    { id: "max", label: "Highest value", is: "number", start: null, decimals: true, effect: "new" },
    { id: "whole", label: "Whole numbers only", is: "yesno", start: false, effect: "new" },
  ],
  sample: item => item.set.min ?? Math.min(12, item.set.max ?? 12),
  check: (n, item) =>
    item.set.whole && !Number.isInteger(n) ? "Must be a whole number"
    : item.set.min != null && n < item.set.min ? "Must be " + item.set.min + " or more"
    : item.set.max != null && n > item.set.max ? "Must be " + item.set.max + " or less"
    : null,
});
