// Takes a question or a tile off, from its tools on the canvas or from its panel.
import { partIn } from "../../shared/draft.ts";
import { ignoreClicks } from "../common/rest.ts";
import { focusOn } from "../common/work.ts";
import { buttonOf, type Editing } from "./editing.ts";

/** The one beside it gets the keyboard and is not picked: whoever presses twice must not take off two. name: what it is called. */
export function takeOff({ draft, open, said }: Editing, id: string, name: string, event: MouseEvent): void {
  const { parts, at } = partIn(draft.doc.value!, id)!, next = parts[at + 1] ?? parts[at - 1];
  draft.make([{ do: "remove", part: id }]);
  open(null);
  ignoreClicks(event);
  said.value = name + " is taken off. Undo brings it back.";
  void focusOn(() => (next ? buttonOf(next.id) : document.querySelector(".add")));
}
