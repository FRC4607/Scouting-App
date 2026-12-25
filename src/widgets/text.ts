import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "text",
  name: "Text",
  hint: "A few words or a longer comment",
  icon: "text",
  kind: "text",
  on: ["form"],
  minWidth: 260,
  settings: [
    { id: "lines", label: "Several lines", is: "yesno", start: true, effect: "look" },
    { id: "example", label: "Example in the empty box", is: "text", start: "", effect: "look" },
  ],
  sample: () => "Quick on the left side",
});
