// Turns a look into CSS variables. base.css and the components only use these names, so a new look needs no new code.
import { contrast, READABLE } from "../../shared/contrast.ts";
import type { LookDoc } from "../../shared/types.ts";

const BLACK = "#000000", WHITE = "#ffffff";
const RED = "#c4161c", LIGHT_RED = "#ff8f87"; // the color of a problem, on light and on dark panels
const GOOD = "#146c37", LIGHT_GOOD = "#4ade80"; // top-quartile metric, readable on light and dark panels
const WARN = "#7c4700", LIGHT_WARN = "#facc15"; // first-event badge, readable on light and dark panels
const BLUE = "#0b5cad", LIGHT_BLUE = "#60b8ff"; // blue alliance scores, readable on light and dark panels

/** Black or white, whichever is easier to read. One of the two always reaches 4.5 to 1. */
const textOn = (color: string) => (contrast(WHITE, color) > contrast(BLACK, color) ? WHITE : BLACK);
/** Picks the light-panel or dark-panel tone that meets 4.5:1 contrast on ground, falling back to ink. */
const toneOn = (darkText: string, lightText: string, ground: string, ink: string) =>
  (contrast(darkText, ground) >= READABLE ? darkText : contrast(lightText, ground) >= READABLE ? lightText : ink);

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
    "--good": toneOn(GOOD, LIGHT_GOOD, look.panel, look.ink),
    "--warn": toneOn(WARN, LIGHT_WARN, look.panel, look.ink),
    "--blue-ink": toneOn(BLUE, LIGHT_BLUE, look.panel, look.ink),
    "--red-ink": toneOn(RED, LIGHT_RED, look.panel, look.ink),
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
