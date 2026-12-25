import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "counter",
  name: "Counter",
  hint: "Tap to count something during a match",
  icon: "plus",
  kind: "number",
  on: ["form"],
  minWidth: 156,
  big: true,
  settings: [
    {
      id: "jump", label: "Second button adds", help: "Leave empty for no second button",
      is: "number", start: null, min: 2, max: 50, effect: "look", notBig: true,
    },
    { id: "max", label: "Highest value", is: "number", start: null, min: 1, effect: "new" },
    { id: "untapped", label: "If nobody taps it", is: "pick", start: "0", from: ["0", "No answer"], effect: "new" },
  ],
  sample: item => Math.min(3, item.set.max ?? 3),
  check: (n, item) =>
    !Number.isInteger(n) || n < 0 ? "Must be a whole number"
    : item.set.max != null && n > item.set.max ? "Must be " + item.set.max + " or less"
    : null,
});
