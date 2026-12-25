// Turns a look into CSS variables. base.css and the components only use these names, so a new look needs no new code.
import type { LookDoc } from "../../shared/types.ts";

const BLACK = "#000000", WHITE = "#ffffff";
const RED = "#c4161c", LIGHT_RED = "#ff8f87"; // the color of a problem, on light and on dark panels
const READABLE = 4.5; // the least contrast for text

/** How bright a color is to the eye, from 0 to 1. Colors are written like #f2b45f. */
function brightness(color: string): number {
  const part = (at: number) => {
    const share = parseInt(color.slice(at, at + 2), 16) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(1) + 0.7152 * part(3) + 0.0722 * part(5);
}

/** 1 for two equal colors, 21 for black on white. */
export function contrast(a: string, b: string): number {
  const x = brightness(a) + 0.05, y = brightness(b) + 0.05;
  return Math.max(x, y) / Math.min(x, y);
}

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
    "color-scheme": textOn(look.ground) === WHITE ? "dark" : "light", // for scroll bars and other parts the browser draws
  };
}

/** The whole page wears this look from now on. */
export function wear(look: LookDoc): void {
  for (const [name, value] of Object.entries(lookVars(look))) document.documentElement.style.setProperty(name, value);
}
