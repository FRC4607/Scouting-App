// Can these words be read on this color? The app picks black or white by it, and a look that nobody could read does not go live.

export const READABLE = 4.5; // the least contrast for text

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
