import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { icons } from "../../src/app/style/icons.ts";
import { contrast, lookVars } from "../../src/app/style/look.ts";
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
  for (const [name, look] of Object.entries(looks)) {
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

test("a phone that has not joined yet wears the look from start/look.json", () => {
  for (const [name, value] of Object.entries(lookVars(looks.dunes))) assert.equal(inCss(name), value, name);
});

test("every widget has a drawing and an icon", () => {
  for (const widget of widgets.values()) {
    assert.ok(existsSync("src/widgets/" + widget.type + ".vue"), widget.type);
    assert.ok(widget.icon in icons, widget.icon);
  }
});

test("fonts come from our own server", () => {
  const places = [...css.matchAll(/url\("([^"]+)"\)/g)].map(found => found[1]!);
  assert.equal(places.length, 3);
  for (const place of places) assert.ok(existsSync("src/app/style/" + place), place);
});
