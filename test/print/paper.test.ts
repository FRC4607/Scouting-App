// How a form fits on paper, worked out from heights that are made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EDGE, LINE, PAPERS, planOf, type Block, type Paper, type Plan } from "../../src/app/print/paper.ts";
import { dice } from "../help/dice.ts";

const HEAD = { narrow: 100, wide: 80 };
const block = (height: number, more: Partial<Block> = {}): Block => ({ height, leads: false, grows: false, ...more });
const ROWS = { 1: 1, 2: 2, 4: 2 };
const COLUMNS = { 1: 2, 2: 2, 4: 1 };

/** px for the questions in every column. */
const roomOf = ({ perPage }: Plan, paper: Paper) => paper.height / ROWS[perPage] - 2 * EDGE - (perPage === 4 ? HEAD.narrow : HEAD.wide);

test("a short form stands four times on a page, a longer one twice, and one that fills the page once", () => {
  const perPage = (questions: number, paper: Paper) => planOf(Array.from({ length: questions }, () => block(50)), HEAD, paper).perPage;
  assert.deepEqual([1, 7, 8, 14, 15, 36].map(n => perPage(n, PAPERS.letter)), [4, 4, 2, 2, 1, 1]);
  assert.deepEqual([1, 8, 9, 16, 17, 36].map(n => perPage(n, PAPERS.a4)), [4, 4, 2, 2, 1, 1]);
});

test("a form that needs more than a page goes on with the next one", () => {
  const { perPage, parts } = planOf(Array.from({ length: 80 }, () => block(50)), HEAD, PAPERS.letter);
  assert.deepEqual([perPage, parts.length], [1, 3]);
});

test("every block stands on the sheet once and in the order of the form, and no column is higher than its room", () => {
  for (let form = 1; form <= 400; form++) {
    const { below: roll } = dice(form), paper = roll(2) ? PAPERS.letter : PAPERS.a4;
    const heightOf = () => 16 + roll(roll(20) ? 120 : 1500); // now and then a very high one
    const blocks = Array.from({ length: 1 + roll(60) }, () => block(heightOf(), { leads: !roll(5), grows: !roll(5) }));
    const plan = planOf(blocks, HEAD, paper), room = roomOf(plan, paper), columns = plan.parts.flat();
    assert.deepEqual(columns.flatMap(column => column.blocks), blocks.map((_, n) => n));
    assert.ok(plan.parts.every(part => part.length <= COLUMNS[plan.perPage]), "too many columns on a page");
    if (plan.perPage > 1) assert.equal(plan.parts.length, 1);
    for (const { blocks: those, lines, zoom } of columns) {
      const height = those.reduce((sum, n) => sum + blocks[n]!.height + (blocks[n]!.grows ? lines * LINE : 0), 0);
      assert.ok(height * zoom <= room + 0.001, "form " + form + ": " + height * zoom + " px in a room of " + room);
      assert.ok(zoom === 1 || those.length === 1, "only a question that is too high by itself gets smaller");
    }
  }
});

test("a heading or a note never stands at the end of a column without the question below it", () => {
  for (let form = 1; form <= 400; form++) {
    const { below: roll } = dice(form), blocks = Array.from({ length: 2 + roll(60) }, () => block(20 + roll(120), { leads: !roll(3) }));
    blocks.at(-1)!.leads = false;
    for (const { blocks: those } of planOf(blocks, HEAD, PAPERS.letter).parts.flat()) assert.equal(blocks[those.at(-1)!]!.leads, false, "form " + form);
  }
});

test("headings without end still fit, although they cannot all stay with the question below them", () => {
  const { parts } = planOf([...Array.from({ length: 200 }, () => block(20, { leads: true })), block(50)], HEAD, PAPERS.letter);
  assert.equal(parts.flat().flatMap(column => column.blocks).length, 201);
  assert.ok(parts.flat().every(column => column.zoom === 1));
});

test("a question that is higher than a page gets smaller, and the others keep their size", () => {
  const plan = planOf([block(50), block(2000), block(50)], HEAD, PAPERS.letter), zooms = plan.parts.flat().map(column => column.zoom);
  assert.equal(plan.perPage, 1);
  assert.equal(Math.round(Math.min(...zooms) * 2000), Math.round(roomOf(plan, PAPERS.letter)));
  assert.deepEqual(zooms.filter(zoom => zoom < 1).length, 1);
});

test("room that is left goes to the longer texts, the same for each in a column", () => {
  const text = block(77, { grows: true }), { parts } = planOf([block(56), block(56), text], HEAD, PAPERS.letter);
  assert.deepEqual(parts, [[{ blocks: [0, 1, 2], lines: 7, zoom: 1 }]]); // 1055 / 2 - 48 - 100 - 189 px are left, and a line needs 26
  const two = planOf([block(56), text, text], HEAD, PAPERS.letter);
  assert.equal(two.parts[0]![0]!.lines, 3);
  assert.equal(planOf([block(56), block(56)], HEAD, PAPERS.letter).parts[0]![0]!.lines, 0);
});

test("half a page and a whole page use both columns, also when one of them would do", () => {
  const { perPage, parts } = planOf([...Array.from({ length: 7 }, () => block(56))], HEAD, PAPERS.letter);
  assert.equal(perPage, 2);
  assert.deepEqual(parts[0]!.map(column => column.blocks.length), [4, 3]);
});

test("a form without any question gives no pages and does not take forever", () => {
  assert.deepEqual(planOf([], HEAD, PAPERS.letter).parts, []);
});
