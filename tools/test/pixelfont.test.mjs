// Tests for tools/lib/pixelfont.mjs: the glyph set, its metrics and the traced
// outlines. The outlines are checked by filling them again under the nonzero
// rule and comparing the pixels with the glyph bitmaps.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ASCENT, CAP_HEIGHT, CHARSET, DESCENT, HEIGHT, X_HEIGHT, bitmapPath, glyph, hasGlyph, layout, measure } from '../lib/pixelfont.mjs';

const PRINTABLE = Array.from({ length: 0x7f - 0x20 }, (_, index) => String.fromCharCode(0x20 + index)).join('');
const SAMPLES = ['Insert Disk 2', 'GAMES', '640K CONVENTIONAL MEMORY OK', 'Too many game ideas, never enough free cycles.', '#0055AA'];

/** The closed loops of a path made of absolute M, H, V and Z commands, as [x, y] corners. */
function loopsOf(d) {
  assert.match(d, /^(?:M-?\d+ -?\d+(?:[HV]-?\d+)+Z)*$/, 'path data uses only M, H, V and Z with integers');
  const loops = [];
  for (const [, command, args] of d.matchAll(/([MHVZ])([^MHVZ]*)/g)) {
    const numbers = args.trim().split(/\s+/).filter(Boolean).map(Number);
    const loop = loops.at(-1);
    if (command === 'M') loops.push([numbers]);
    else if (command === 'H') loop.push([numbers[0], loop.at(-1)[1]]);
    else if (command === 'V') loop.push([loop.at(-1)[0], numbers[0]]);
  }
  return loops;
}

/** The pixels of a width x height area that a path fills under the nonzero rule. */
function filledRows(d, width, height) {
  const edges = loopsOf(d).flatMap((loop) => loop.map((point, index) => [point, loop[(index + 1) % loop.length]]));
  const rows = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      let winding = 0;
      for (const [[x0, y0], [x1, y1]] of edges) {
        if (x0 === x1 && x0 > x + 0.5 && Math.min(y0, y1) < y + 0.5 && y + 0.5 < Math.max(y0, y1)) winding += y1 > y0 ? 1 : -1;
      }
      row += winding === 0 ? '.' : '#';
    }
    rows.push(row);
  }
  return rows;
}

function bounds(d) {
  const points = loopsOf(d).flat();
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function inkRows(rows) {
  const used = rows.map((row, index) => (row.includes('#') ? index : -1)).filter((index) => index >= 0);
  return { top: used[0], bottom: used.at(-1) };
}

describe('pixelfont', () => {
  test('every printable ASCII character has a glyph that fits the grid', () => {
    assert.equal(CHARSET, PRINTABLE);
    for (const char of PRINTABLE) {
      assert.ok(hasGlyph(char), `"${char}" has a glyph`);
      const { width, rows } = glyph(char);
      assert.equal(rows.length, HEIGHT, `"${char}" is ${HEIGHT} rows tall`);
      for (const row of rows) assert.match(row, new RegExp(`^[#.]{${width}}$`), `"${char}" rows are ${width} pixels wide`);
      if (char === ' ') {
        assert.ok(rows.every((row) => !row.includes('#')), 'the space is empty');
        continue;
      }
      assert.ok(rows.some((row) => row[0] === '#') && rows.some((row) => row[width - 1] === '#'), `"${char}" is as wide as its ink`);
    }
    for (const char of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
      assert.deepEqual(inkRows(glyph(char).rows), { top: ASCENT - CAP_HEIGHT, bottom: ASCENT - 1 }, `"${char}" is a capital on the baseline`);
    }
    const tops = { b: 0, d: 0, f: 0, h: 0, i: 0, j: 0, k: 0, l: 0, t: 1 };
    for (const char of 'abcdefghijklmnopqrstuvwxyz') {
      const expected = { top: tops[char] ?? ASCENT - X_HEIGHT, bottom: 'gjpqy'.includes(char) ? ASCENT + DESCENT - 1 : ASCENT - 1 };
      assert.deepEqual(inkRows(glyph(char).rows), expected, `"${char}" sits on the x-height grid`);
    }
    assert.equal(hasGlyph('—'), false);
  });

  test('the measured width equals the laid-out width', () => {
    const cases = [
      ...[...PRINTABLE].filter((char) => char !== ' ').map((text) => ({ text, scale: 1, tracking: 0 })),
      ...SAMPLES.flatMap((text) => [{ text, scale: 1, tracking: 0 }, { text, scale: 3, tracking: 0 }, { text, scale: 2, tracking: 5 }, { text, scale: 2, tracking: -2 }]),
    ];
    for (const { text, scale, tracking } of cases) {
      const measured = measure(text, { scale, tracking });
      const laidOut = layout(text, { scale, tracking, x: 5, y: -3 });
      assert.equal(laidOut.width, measured.width, `width of "${text}" at scale ${scale}, tracking ${tracking}`);
      const box = bounds(laidOut.d);
      assert.equal(box.left, 5, `"${text}" starts at x`);
      assert.equal(box.right, 5 + measured.width, `"${text}" ends at x + width`);
      assert.ok(box.top >= -3 && box.bottom <= -3 + measured.height, `"${text}" stays in its line box`);
    }
    assert.deepEqual(measure('Ab', { scale: 2 }), { width: 2 * (6 + 1 + 6), height: 2 * HEIGHT, baseline: 2 * ASCENT, capHeight: 2 * CAP_HEIGHT, xHeight: 2 * X_HEIGHT, descent: 2 * DESCENT });
    assert.equal(measure('').width, 0);
  });

  test('outlines fill exactly the glyph pixels, holes and corner contacts included', () => {
    for (const char of PRINTABLE) {
      const { width, rows } = glyph(char);
      assert.deepEqual(filledRows(layout(char).d, width, HEIGHT), rows, `"${char}" at scale 1`);
      const doubled = rows.flatMap((row) => {
        const wide = row.replace(/./g, '$&$&');
        return [wide, wide];
      });
      assert.deepEqual(filledRows(layout(char, { scale: 2 }).d, 2 * width, 2 * HEIGHT), doubled, `"${char}" at scale 2`);
    }
    const checker = ['#.#', '.#.', '#.#'];
    assert.deepEqual(filledRows(bitmapPath(checker), 3, 3), checker);
    assert.equal(loopsOf(bitmapPath(checker)).length, 5, 'pixels that touch only at a corner keep their own outlines');
    assert.equal(bitmapPath(['###', '# #', '###'], { scale: 2, x: 1, y: 1 }), 'M1 1H7V7H1ZM3 3V5H5V3Z');
  });

  test('rejects positions and scales off the unit grid, and characters without a glyph', () => {
    assert.throws(() => measure('2', { scale: 1.5 }), RangeError);
    assert.throws(() => measure('2', { scale: 0 }), RangeError);
    assert.throws(() => measure('22', { tracking: 0.5 }), RangeError);
    assert.throws(() => measure('22', { scale: 2, tracking: -3 }), RangeError);
    assert.throws(() => layout('2', { x: 0.5 }), RangeError);
    assert.throws(() => bitmapPath(['#'], { y: 1.5 }), RangeError);
    assert.throws(() => layout('Insert Disk 2—'), /no glyph for "—" \(U\+2014\)/);
  });
});
