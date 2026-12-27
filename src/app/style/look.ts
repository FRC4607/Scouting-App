// Turns a look into CSS variables. base.css and the components only use these names, so a new look needs no new code.
import { contrast, READABLE } from "../../shared/contrast.ts";
import type { LookDoc } from "../../shared/types.ts";

const BLACK = "#000000", WHITE = "#ffffff";
const RED = "#c4161c", LIGHT_RED = "#ff8f87"; // the color of a problem, on light and on dark panels

/** Black or white, whichever is easier to read. One of the two always reaches 4.5 to 1. */
const textOn = (color: string) => (contrast(WHITE, color) > contrast(BLACK, color) ? WHITE : BLACK);

export function lookVars(look: LookDoc): Record<string, string> {
  return {
    "--ground": look.ground,
    "--panel": look.panel,
    "--ink": look.ink,
    "--soft": look.soft,
    "--line": look.line,
    "--accent": look.accent,
    "--on-accent": textOn(look.accent),
    "--wrong": contrast(RED, look.panel) >= READABLE ? RED : LIGHT_RED,
    "--radius": look.radius + "px",
    "--edge": look.edge + "px",
    "--text": look.size === "large" ? "1.12" : "1",
    "--dark": textOn(look.ground) === WHITE ? "1" : "0", // for a logo of one color
    "color-scheme": textOn(look.ground) === WHITE ? "dark" : "light", // for scroll bars and other parts the browser draws
  };
}

/** The whole page wears this look from now on. */
export function wear(look: LookDoc): void {
  for (const [name, value] of Object.entries(lookVars(look))) document.documentElement.style.setProperty(name, value);
}
