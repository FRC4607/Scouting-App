import { defineWidget } from "./widget.ts";

export default defineWidget({
  type: "choice",
  name: "Choice",
  hint: "Pick from a list you write",
  icon: "list",
  kind: "choice",
  on: ["form"],
  minWidth: 260,
  options: true,
  settings: [
    { id: "many", label: "Allow more than one", is: "yesno", start: false, effect: "fixed" },
    {
      id: "extra", label: "Extra button", help: "For example Can’t tell. It is kept apart from the options.",
      is: "text", start: "", effect: "words",
    },
  ],
  sample: item => (item.set.many ? [item.options?.[0]?.id ?? ""] : item.options?.[0]?.id ?? ""),
});
