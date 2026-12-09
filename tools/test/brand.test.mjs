// Tests for the brand building blocks in tools/lib/palette.mjs and
// tools/lib/marks.mjs: the rules the marks are built on. How they look is
// judged in the visual review of the rendered previews.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { AVATAR_SIZE, ICON_SIZE, avatar, gamesLockup, icon, iconGeometry, lockup, wordmark } from '../lib/marks.mjs';
import { contrast, palette, theme } from '../lib/palette.mjs';

const THEMES = ['light', 'dark'];

/** The <path> elements of a fragment, in paint order. */
function pathsOf(svg) {
  return [...svg.matchAll(/<path(?: class="([^"]*)")? fill="([^"]*)" d="([^"]*)"\/>/g)].map(([, className, fill, d]) => ({ className, fill, d }));
}

/** The horizontal and vertical edges of path data made of absolute M, L, H, V, A and Z. */
function straightEdges(d) {
  const edges = [];
  let current = null;
  let start = null;
  for (const [, command, args] of d.matchAll(/([MLHVAZ])([^MLHVAZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    let next;
    if (command === 'M') {
      start = current = [n[0], n[1]];
      continue;
    }
    if (command === 'L') next = [n[0], n[1]];
    else if (command === 'H') next = [n[0], current[1]];
    else if (command === 'V') next = [current[0], n[0]];
    else if (command === 'A') next = [n[5], n[6]];
    else next = start;
    if (command !== 'A') {
      if (next[1] === current[1] && next[0] !== current[0]) edges.push({ axis: 'y', at: next[1] });
      if (next[0] === current[0] && next[1] !== current[1]) edges.push({ axis: 'x', at: next[0] });
    }
    current = next;
  }
  return edges;
}

describe('palette', () => {
  test('meets the contrast rules on both GitHub themes', () => {
    assert.equal(palette.bgLight, '#ffffff');
    assert.equal(palette.bgDark, '#0d1117');
    for (const ground of [palette.bgLight, palette.bgDark, palette.screen]) {
      assert.ok(contrast(palette.disk, ground) >= 3, `disk on ${ground}`);
      assert.ok(contrast(palette.accent, ground) >= 3, `accent on ${ground}`);
    }
    assert.ok(contrast(palette.ink, palette.label) >= 7, 'the "2" on the label');
    for (const name of THEMES) {
      const colors = theme(name);
      assert.ok(contrast(colors.ink, colors.background) >= 7, `${name} lettering`);
      assert.ok(contrast(colors.muted, colors.background) >= 7, `${name} secondary lettering`);
    }
    assert.ok(contrast(palette.paper, palette.screen) >= 7, 'paper on screen');
    assert.throws(() => theme('sepia'), RangeError);
  });
});

describe('marks', () => {
  test('draw one path per colour, keep the paint order and give the cursor its own path', () => {
    for (const name of THEMES) {
      for (const mark of [wordmark({ theme: name }), icon({ theme: name }), avatar({ theme: name }), lockup({ theme: name }), gamesLockup({ theme: name })]) {
        const fills = pathsOf(mark.svg).filter((path) => !path.className).map((path) => path.fill);
        assert.equal(new Set(fills).size, fills.length, `one path per colour in ${mark.svg.slice(0, 80)}`);
      }
      for (const mark of [icon({ theme: name }), avatar({ theme: name }), lockup({ theme: name }), gamesLockup({ theme: name })]) {
        const order = pathsOf(mark.svg).filter((path) => !path.className).map((path) => path.fill);
        assert.ok(order.indexOf(palette.disk) < order.indexOf(palette.label), 'the label is painted over the disk');
        assert.ok(order.indexOf(palette.label) < order.indexOf(palette.ink), 'the "2" is painted over the label');
      }
      for (const mark of [wordmark({ theme: name }), lockup({ theme: name }), gamesLockup({ theme: name })]) {
        const cursors = pathsOf(mark.svg).filter((path) => path.className === 'cursor');
        assert.equal(cursors.length, 1);
        assert.equal(cursors[0].fill, palette.accent);
      }
      assert.equal(pathsOf(wordmark({ theme: name, cursor: false }).svg).length, 1);
    }
  });

  test('scale with the unit and keep every straight edge on the grid', () => {
    for (const unit of [1, 2, 3]) {
      assert.deepEqual([icon({ unit }).width, icon({ unit }).height], [ICON_SIZE * unit, ICON_SIZE * unit]);
      assert.deepEqual([avatar({ unit }).width, avatar({ unit }).height], [AVATAR_SIZE * unit, AVATAR_SIZE * unit]);
      for (const make of [wordmark, lockup, gamesLockup]) {
        const base = make();
        const scaled = make({ unit, x: 7, y: 11 });
        assert.deepEqual([scaled.width, scaled.height], [base.width * unit, base.height * unit]);
        for (const { d } of pathsOf(scaled.svg)) {
          for (const edge of straightEdges(d)) assert.ok(Number.isInteger((edge.at - (edge.axis === 'x' ? 7 : 11)) / unit), `edge at ${edge.axis} = ${edge.at}`);
        }
      }
    }
    for (const { d } of pathsOf(icon({ small: true }).svg)) {
      for (const edge of straightEdges(d)) assert.equal(edge.at % 2, 0, `favicon edge at ${edge.axis} = ${edge.at} is on an even unit`);
    }
    assert.throws(() => icon({ unit: 1.5 }), RangeError);
    assert.throws(() => lockup({ x: 0.5 }), RangeError);
    assert.throws(() => wordmark({ theme: 'sepia' }), RangeError);
  });

  test('the slot lies on the axis of the label and the "2", in the icon and the favicon alike', () => {
    const axis = (box) => box.x + box.width / 2;
    const [full, small] = [iconGeometry(), iconGeometry({ small: true })];
    for (const g of [full, small]) {
      assert.equal(axis(g.slot), axis(g.label), `slot ${g.slot.x} to ${g.slot.x + g.slot.width} on the label's axis`);
      assert.equal(axis(g.slot), axis(g.digit), 'slot on the axis of the "2"');
    }
    assert.deepEqual([full.slot.x, full.slot.width], [small.slot.x, small.slot.width], 'both cuts open the slot in the same columns');
  });

  test('the avatar keeps the whole disk inside the round crop', () => {
    const { size, radius } = iconGeometry();
    const inset = (AVATAR_SIZE - ICON_SIZE) / 2;
    const centre = AVATAR_SIZE / 2;
    // The farthest points of the disk are on its rounded corners; the chamfered
    // corner is cut further in.
    for (const [cx, cy] of [[radius, radius], [radius, size - radius], [size - radius, size - radius]]) {
      assert.ok(Math.hypot(inset + cx - centre, inset + cy - centre) + radius < centre, `corner at ${cx}, ${cy}`);
    }
    assert.match(avatar().svg, new RegExp(`^<path fill="${palette.screen}" d="M0 0H${AVATAR_SIZE}V${AVATAR_SIZE}H0Z"/>`));
  });
});
