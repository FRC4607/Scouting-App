// A logo in black or in white alone can be drawn in either of the two, so that it is seen on light and on dark looks. All others stay as they are.

const SIDE = 64, NEAR = 60; // px, and how far two shades of 0 to 255 may lie apart, because of soft edges

/** The picture is black, white or one gray, and one can see through the rest of it. */
export function isOneColor(picture: HTMLImageElement): boolean {
  const pen = new OffscreenCanvas(SIDE, SIDE).getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(picture, 0, 0, SIDE, SIDE);
  const { data } = pen.getImageData(0, 0, SIDE, SIDE);
  let darkest = 255, lightest = 0, clear = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3]! < 10) clear++;
    if (data[at + 3]! < 200) continue; // an edge
    const color = data.subarray(at, at + 3);
    darkest = Math.min(darkest, ...color);
    lightest = Math.max(lightest, ...color);
  }
  return lightest - darkest < NEAR && clear > data.length / 4 / 20;
}
