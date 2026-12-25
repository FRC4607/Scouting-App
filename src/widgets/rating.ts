import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "rating",
  name: "Rating",
  hint: "1 to 5, with words at both ends",
  icon: "star",
  kind: "number",
  on: ["form"],
  minWidth: 260,
  settings: [
    { id: "low", label: "Word at 1", is: "text", start: "Weak", effect: "words" },
    { id: "high", label: "Word at 5", is: "text", start: "Strong", effect: "words" },
    {
      id: "extra", label: "Extra button", help: "For example No defense or Can’t tell. It is never counted as a number.",
      is: "text", start: "", effect: "words",
    },
  ],
  sample: () => 4,
  check: n => (Number.isInteger(n) && n >= 1 && n <= 5 ? null : "Must be 1 to 5"),
});
