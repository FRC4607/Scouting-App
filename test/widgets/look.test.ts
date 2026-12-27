import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { icons } from "../../src/app/style/icons.ts";
import { lookVars } from "../../src/app/style/look.ts";
import { LOOKS } from "../../src/app/style/looks.ts";
import startLook from "../../src/server/start/look.json" with { type: "json" };
import { contrast } from "../../src/shared/contrast.ts";
import type { LookDoc } from "../../src/shared/types.ts";
import { widgets } from "../../src/widgets/index.ts";
import { looks } from "../help/samples.ts";

const css = readFileSync("src/app/style/base.css", "utf8");
const inCss = (name: string) => new RegExp("^  " + name + ": ([^;]+);", "m").exec(css)?.[1];

test("contrast is counted like the WCAG does it", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#777777", "#777777"), 1);
  assert.equal(contrast("#777777", "#ffffff").toFixed(2), "4.48");
});

test("the words on the accent are black or white and readable on every color an admin can pick", () => {
  for (let color = 0; color <= 0xffffff; color += 2829) {
    const accent = "#" + color.toString(16).padStart(6, "0"), words = lookVars({ ...looks.dunes, accent })["--on-accent"]!;
    assert.ok(["#000000", "#ffffff"].includes(words));
    assert.ok(contrast(words, accent) >= 4.5, accent);
  }
});

test("all three looks are readable, also what is wrong and what is selected", () => {
  const pairs = ["ink on ground", "ink on panel", "soft on ground", "soft on panel", "panel on ink", "on-accent on accent", "wrong on panel"];
  const ready = Object.entries(LOOKS).map(([name, { look }]) => [name, { ...looks.dunes, ...look }] as const); // as they are before a team changes them
  for (const [name, look] of [...Object.entries(looks), ...ready]) {
    assert.equal(look.preset, name, "the editor finds by it which one a team has");
    const color = lookVars(look);
    for (const pair of pairs) {
      const [words, ground] = pair.split(" on ");
      assert.ok(contrast(color["--" + words]!, color["--" + ground]!) >= 4.5, name + ": " + pair);
    }
  }
});

test("white is readable on the red and the blue of the alliances", () => {
  for (const side of ["--red", "--blue"]) assert.ok(contrast("#ffffff", inCss(side)!) >= 4.5, side);
});

test("a new server and a phone that has not joined yet both wear the look of the team, which is Hex with blue buttons and soft corners", () => {
  const { kind, app, logo, ...look } = startLook;
  assert.deepEqual(look, { ...LOOKS.hex.look, accent: "#0b5cad", radius: 6 });
  for (const [name, value] of Object.entries(lookVars(startLook as LookDoc))) assert.equal(inCss(name), value, name);
});

test("every widget has a drawing and an icon", () => {
  for (const widget of widgets.values()) {
    const drawings = ["src/widgets/", "src/widgets/results/"].map(folder => folder + widget.type + ".vue"); // of a form, or of a result screen
    assert.ok(drawings.some(drawing => existsSync(drawing)), widget.type);
    assert.ok(widget.icon in icons, widget.icon);
  }
});

test("fonts come from our own server", () => {
  const places = [...css.matchAll(/url\("([^"]+)"\)/g)].map(found => found[1]!);
  assert.equal(places.length, 3);
  for (const place of places) assert.ok(existsSync("src/app/style/" + place), place);
});
