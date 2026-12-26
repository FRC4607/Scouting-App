// What keeps a form, a result screen or the look from going live, and what the list before a publish says about saved answers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { crc32, deflateSync } from "node:zlib";
import { changesOf } from "../../src/shared/changes.ts";
import { checkDoc } from "../../src/shared/check.ts";
import { askedIn, itemsOf, slug } from "../../src/shared/form.ts";
import type { Asked, FormDoc, Item, LookDoc, PageDoc, Version } from "../../src/shared/types.ts";

const start = <D = FormDoc>(name: string) => JSON.parse(readFileSync("src/server/start/" + name + ".json", "utf8")) as D;
const version = (doc: FormDoc, number: number): Version<FormDoc> => ({ id: "v_" + number, design: "d", number, doc, hash: "", needs: [], note: "", by: "Sam", at: "" });
const find = (doc: FormDoc, column: string): Item => itemsOf(doc).find(i => i.column === column)!;
const says = (stops: ReturnType<typeof checkDoc>) => stops.map(stop => stop.says).join();

test("what is longer than its box in the editor cannot go live, and neither can the same option twice", () => {
  const long = (n: number) => "x".repeat(n), cases: [change: (doc: FormDoc, choice: Item) => void, says: string][] = [
    [doc => { doc.title = long(81); }, "The title is longer than 80 letters"],
    [doc => { doc.pages[1]!.title = long(81); }, "The name of the page " + long(40) + "… is longer than 80 letters"],
    [(_, choice) => { choice.label = long(121); }, long(40) + "… is too long. Use the help text for the rest."],
    [(_, choice) => { choice.help = long(301); }, "The help text of Climb is longer than 300 letters"],
    [(_, choice) => { choice.options![0]!.label = long(81); }, "Climb: option " + long(40) + "… is longer than 80 letters"],
    [(_, choice) => { choice.options![0]!.label = "high "; }, "Climb has the same option twice"],
  ];
  const climb: Item = { id: "q_climb1", type: "choice", label: "Climb", width: "full", set: {}, options: [{ id: "o_low", label: "Low" }, { id: "o_high", label: "High" }] };
  for (const [change, sentence] of cases) {
    const doc = start("match"), choice = structuredClone(climb);
    doc.pages[1]!.items.push(choice);
    assert.deepEqual(checkDoc(doc, []), []);
    change(doc, choice);
    assert.equal(says(checkDoc(doc, [])), sentence);
  }
  const page: PageDoc = { kind: "page", title: long(81), about: "team", items: [] };
  assert.equal(says(checkDoc(page, [])), "The title is longer than 80 letters");
});

test("a form that has asked 700 questions over the years takes no new one", () => {
  const asked = Array.from({ length: 699 }, (_, n) => ({ id: "q_old" + n }) as Asked), doc = start("ranking");
  assert.match(says(checkDoc(doc, asked)), /^This form has asked more than 700 different questions over time\./);
  assert.deepEqual(checkDoc(doc, asked.slice(1)), []);
});

/** One color, so a few thousand letters are enough for any size. */
function png(width: number, height: number): string {
  const head = Buffer.alloc(13), chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]), [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([1, 0, 0, 0, 0], 8);
  const rows = deflateSync(Buffer.alloc((Math.ceil(width / 8) + 1) * height), { level: 9 });
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", rows), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

test("a look goes live only when its words can be read and its logo is a picture that every phone can show", () => {
  const live = start<LookDoc>("look"), webp = Buffer.from("RIFF1234WEBPVP8 ").toString("base64");
  const check = (more: Partial<LookDoc>) => says(checkDoc({ ...live, ...more }, [])), png64 = "data:image/png;base64,";
  for (const logo of ["", live.logo, png64 + png(1024, 1024), "data:image/jpeg;base64,/9j/4AAQ", "data:image/webp;base64," + webp]) assert.equal(check({ logo }), "", logo.slice(0, 60));
  const none = "The logo must be a PNG, JPEG or WebP picture", huge = "The logo is too large. Use one with 1024 px on a side at most.", unreadable = "Some words cannot be read on the background or on the cards. Pick one of the three looks again.";
  const cases: [Partial<LookDoc>, string][] = [
    [{ logo: png64 + "AAAA" }, none], [{ logo: png64 + Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64") }, none], [{ logo: "https://example.org/x.png" }, none],
    [{ logo: png64 + live.logo.slice(22, 40) }, none], [{ logo: "data:image/svg+xml;base64,PHN2Zy8+" }, none],
    [{ logo: png64 + png(13_000, 13_000) }, huge], [{ logo: png64 + png(20, 1025) }, huge],
    [{ logo: live.logo.replace(/=+$/, "") + "A".repeat(30_000) }, "The logo is too large. Use one under 20 KB."],
    [{ panel: "#262626" }, unreadable], [{ ground: "#777777", ink: "#767676" }, unreadable], [{ soft: "#d8c6a8" }, unreadable],
    [{ ink: "black" }, "The color ink must look like #f2b45f"],
    [{ radius: 41 }, "The corners must be 0 to 40 px round"], [{ radius: -1 }, "The corners must be 0 to 40 px round"], [{ edge: 9 }, "The lines must be 0 to 8 px wide"],
    [{ app: " " }, "The name of the app must have 1 to 40 letters"],
  ];
  for (const [more, sentence] of cases) assert.equal(check(more), sentence);
});

test("the list of changes says what happens to saved answers, and names no number when there are none", () => {
  const live = start("match"), asked = askedIn([version(live, 1)]), driver = find(live, "driver_rank"), broke = find(live, "breakdown");
  const lines = (change: (doc: FormDoc) => void, saved = {}, before: FormDoc | null = live) => {
    const next = structuredClone(live);
    change(next);
    return changesOf(before, next, asked, saved).map(({ what, about, data }) => [what, about.replace(/ \(.*\)$/, ""), data].join(" | "));
  };
  const without = (doc: FormDoc) => { doc.pages[1]!.items = doc.pages[1]!.items.filter(({ id }) => id !== driver.id); }, big = (doc: FormDoc) => { delete doc.pages[0]!.big; };
  const old = structuredClone(live);
  without(old);
  assert.deepEqual([
    lines(without, { [driver.id]: 12 }), lines(without, { [driver.id]: 1 }), lines(without),
    lines(doc => { find(doc, "driver_rank").label = "Driver skill"; }), lines(doc => { find(doc, "driver_rank").set.high = "Great"; }, { [driver.id]: 1 }),
    lines(() => {}, { [driver.id]: 12 }, old), lines(() => {}, {}, old), lines(() => {}, {}, null), lines(() => {}, { [driver.id]: 2 }, null),
    lines(doc => { find(doc, "driver_rank").help = "Ask the drive coach"; }), lines(big),
    lines(doc => { doc.pages[1]!.items.unshift(...doc.pages[0]!.items.splice(doc.pages[0]!.items.findIndex(({ id }) => id === broke.id), 1)); }),
  ].flat(), [
    "Retired | Driver rank | No longer asked. Its 12 saved answers stay in the data.", "Retired | Driver rank | No longer asked. Its 1 saved answer stays in the data.",
    "Retired | Driver rank | No longer asked. It has no answers yet.",
    "Renamed | Driver rank is now Driver skill | Same column, with its answers.", "Changed words | Driver rank | Same column, with its 1 saved answer.",
    "Added | Driver rank | Back in the form. Its 12 saved answers line up again.", "Added | Driver rank | Back in the form. It has no answers yet.",
    "First version | Match | It has no answers yet.", "First version | Match | Its saved answers line up again.",
    "Changed how it looks | Driver rank | Saved answers stay as they are.", "Big buttons | Off for Match | In new reports an untapped yes or no stays empty.",
    "Moved | Broke down? to Finish | In new reports an untapped yes or no stays empty.",
  ]);
});

test("what is only sorted or only taken off is a change too, or nobody could publish it alone", () => {
  const item = (id: string, type: string, more: Partial<Item> = {}): Item => ({ id, type, label: id, width: "full", set: {}, ...more });
  const options = [{ id: "o_low", label: "Low" }, { id: "o_high", label: "High" }], form = (...items: Item[]): FormDoc => ({ kind: "form", title: "T", about: "robot", pages: [{ id: "p_1", title: "P", items }] });
  const screen = (...items: Item[]): PageDoc => ({ kind: "page", title: "T", about: "team", items }), says = (...change: Parameters<typeof changesOf>) => changesOf(...change).map(({ what, about, data }) => [what, about, data]);
  const climb = item("Climb", "choice", { options }), sorted = { ...climb, options: options.toReversed() }, [tile, other] = [item("Numbers", "rest"), item("Words", "comments")];
  assert.deepEqual(says(form(climb), form(sorted), [], {}), [["Reordered options", "Climb", "Old answers are not affected."]]);
  assert.deepEqual(says(form(climb, item("Finish", "heading")), form(climb), [], {}), [["Removed", "Finish", "Saved answers stay as they are."]]);
  assert.deepEqual(says(screen(tile, other), screen(other), [], {}), [["Removed", "Numbers", "Saved answers stay as they are."]]);
  assert.deepEqual(says(screen(tile, other), screen(other, tile), [], {}), [["Reordered", "the tiles", "Saved answers stay as they are."]]);
});

test("a tile that shows another question is one line, and its other settings are a second one", () => {
  const asked = askedIn([version(start("match"), 1)]), [cycles, driver] = ["teleop_cycles", "driver_rank"].map(column => find(start("match"), column).id) as [string, string];
  const tile = (question: string, more: Partial<Item> = {}, how = "Average"): PageDoc =>
    ({ kind: "page", title: "T", about: "team", items: [{ id: "t_1", type: "stat", label: "", width: "half", set: { question, how }, ...more }] });
  const says = (next: PageDoc) => changesOf(tile(cycles), next, asked, {}).map(({ what, about }) => what + " | " + about);
  assert.deepEqual(says(tile(driver)), ["Another question | Teleop cycles is now Driver rank"]);
  assert.deepEqual(says(tile(driver, {}, "Highest")), ["Another question | Teleop cycles is now Driver rank", "Changed settings | Driver rank"]);
  assert.deepEqual(says(tile(cycles, { label: "Fuel" })), ["Renamed | Teleop cycles is now Fuel"]);
  assert.deepEqual(says(tile(driver, { label: "Fuel" })), ["Renamed | Teleop cycles is now Fuel", "Changed settings | Fuel"], "its new name does not say it");
});

test("a name in another language keeps its letters in the short name", () => {
  assert.deepEqual(["Équipe", "Señal", "10 % Größe"].map(label => slug(label)), ["equipe", "senal", "q10_gro_e"]);
});
