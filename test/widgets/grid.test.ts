import assert from "node:assert/strict";
import { test } from "node:test";
import { COLUMNS, GAP, spansOf, tileSpansOf } from "../../src/app/form/grid.ts";
import type { Item, Width } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import { question } from "../help/samples.ts";

const EDGES = 20; // px left and right of the questions together, and as much above and below them
const FRAME = 196; // px for the header, the tabs and the buttons at the bottom, on a phone that stands upright
const LOW_FRAME = 146; // the same on a phone that lies on its side

const WIDTHS: Width[] = ["quarter", "third", "half", "full"];
const pxOf = (span: number, room: number) => ((room + GAP) * span) / COLUMNS - GAP;
const counters = (count: number, width: Width = "full"): Item[] =>
  Array.from({ length: count }, (_, n) => question("counter", "Count " + n, {}, { width }));

test("two counters stand side by side on a phone of 360 px and below each other on one of 320 px", () => {
  assert.deepEqual(spansOf(counters(2, "half"), 360 - EDGES), [6, 6]);
  assert.deepEqual(spansOf(counters(2, "half"), 320 - EDGES), [12, 12]);
});

test("a question is as wide as the form says when there is room", () => {
  assert.deepEqual(WIDTHS.map(width => spansOf(counters(1, width), 1000)[0]), [3, 4, 6, 12]);
});

test("nothing gets narrower than its widget can be, on any screen", () => {
  for (let room = 300; room <= 1346; room += 7)
    for (const { type, minWidth } of widgets.values())
      for (const width of WIDTHS) {
        const span = spansOf([question(type, "Q", {}, { width })], room)[0]!;
        assert.ok(pxOf(span, room) >= Math.min(minWidth, room), type + " " + width + " in " + room);
      }
});

test("up to eight big buttons fit without scrolling, big enough to hit, on every phone and tablet", () => {
  const upright = [[320, 454], [320, 568], [360, 640], [390, 706], [430, 932], [768, 1024], [1024, 768], [1366, 657]] as const;
  const lying = [[568, 320], [667, 375], [844, 390]] as const;
  const places = [...upright.map(([width, height]) => [width, height - FRAME]), ...lying.map(([width, height]) => [width, height - LOW_FRAME])];
  for (const [width, height] of places as [number, number][])
    for (let count = 1; count <= 8; count++)
      for (const wish of WIDTHS) {
        const spans = tileSpansOf(counters(count, wish), width - EDGES, height - EDGES);
        const rows = spans.reduce((sum, span) => sum + span) / COLUMNS, high = (height - EDGES + GAP) / rows - GAP;
        const name = count + " " + wish + " in " + width + " by " + height;
        assert.ok(high >= 44, name + " are " + high + " px high");
        assert.ok(spans.every(span => pxOf(span, width - EDGES) >= 130), name + " are too narrow");
      }
});

test("big buttons stay as the form says while they are high enough, and leave no holes", () => {
  assert.deepEqual(tileSpansOf(counters(3), 340, 450), [12, 12, 12]);
  assert.deepEqual(tileSpansOf(counters(8), 300, 352), [6, 6, 6, 6, 6, 6, 6, 6]);
  assert.deepEqual(tileSpansOf(counters(7), 300, 352), [6, 6, 6, 6, 6, 6, 12]);
  assert.deepEqual(tileSpansOf([...counters(1), ...counters(3, "half")], 700, 600), [12, 6, 6, 12]);
});
