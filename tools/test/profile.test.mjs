// Tests for tools/compositions/profile.mjs: the rules the org profile banners
// are built on. How they look is judged in the visual review of the rendered
// previews, which run with reduced motion and so never see the cursor blink.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import profile from '../compositions/profile.mjs';
import { gamesLockup } from '../lib/marks.mjs';
import { palette } from '../lib/palette.mjs';

const BANNERS = { light: 'profile/assets/banner-light.svg', dark: 'profile/assets/banner-dark.svg' };
const LOCKUP_UNIT = 3;

function banners() {
  const entries = profile();
  assert.deepEqual(entries.map((entry) => entry.path).sort(), Object.values(BANNERS).sort());
  return Object.fromEntries(Object.entries(BANNERS).map(([name, file]) => [name, entries.find((entry) => entry.path === file).svg]));
}

function rootSize(svg) {
  const root = /<svg\b[^>]*>/.exec(svg)[0];
  const value = (name) => Number(new RegExp(`\\s${name}="([^"]*)"`).exec(root)[1]);
  return { width: value('width'), height: value('height') };
}

/** The <path> elements in paint order. */
function pathsOf(svg) {
  return [...svg.matchAll(/<path(?: class="([^"]*)")? fill="([^"]*)" d="([^"]*)"\/>/g)].map(([, className, fill, d]) => ({ className, fill, d }));
}

/** The box spanned by the end points of path data made of absolute M, H, V, A and Z. */
function extent(d) {
  const xs = [];
  const ys = [];
  for (const [, command, args] of d.matchAll(/([MHVAZ])([^MHVAZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (command === 'M' || command === 'A') {
      xs.push(n.at(-2));
      ys.push(n.at(-1));
    } else if (command === 'H') {
      xs.push(n[0]);
    } else if (command === 'V') {
      ys.push(n[0]);
    }
  }
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The style sheet with every @media block cut out, plus the blocks themselves. */
function splitMedia(css) {
  const blocks = [];
  let rest = css;
  for (let start = rest.indexOf('@media'); start !== -1; start = rest.indexOf('@media')) {
    let depth = 0;
    let end = rest.indexOf('{', start);
    do {
      if (rest[end] === '{') depth++;
      if (rest[end] === '}') depth--;
      end++;
    } while (depth > 0 && end < rest.length);
    blocks.push(rest.slice(start, end));
    rest = rest.slice(0, start) + rest.slice(end);
  }
  return { outside: rest, blocks };
}

describe('profile banners', () => {
  test('draw the centred games lockup on an opaque panel in a wide format', () => {
    for (const [name, svg] of Object.entries(banners())) {
      const { width, height } = rootSize(svg);
      assert.ok(width / height >= 3 && width / height <= 4, `${name}: ${width} x ${height} is not between 3:1 and 4:1`);
      assert.match(svg, /<title>[^<]+<\/title>/);

      // The panel comes first: navy for the boot screen, a white card inside a
      // grey hairline for light pages.
      const paths = pathsOf(svg);
      const ground = name === 'dark' ? [palette.screen] : [palette.shutter, palette.bgLight];
      assert.deepEqual(paths.slice(0, ground.length).map((path) => path.fill), ground, `${name}: the panel`);
      assert.deepEqual(extent(paths[0].d), { x: 0, y: 0, width, height }, `${name}: the panel spans the banner`);

      // Every layer of the lockup in this theme, drawn centred and in its own
      // colour, which tells the two themes apart.
      const size = gamesLockup({ unit: LOCKUP_UNIT });
      const mark = gamesLockup({ unit: LOCKUP_UNIT, theme: name, x: (width - size.width) / 2, y: (height - size.height) / 2 });
      for (const layer of mark.layers) {
        const drawn = paths.find((path) => path.d.includes(layer.d));
        assert.ok(drawn, `${name}: the lockup layer at ${JSON.stringify(layer.box)} is drawn in place`);
        assert.equal(drawn.fill, layer.fill);
      }
    }
  });

  test('blink the cursor only for visitors without a reduced-motion preference', () => {
    for (const [name, svg] of Object.entries(banners())) {
      assert.doesNotMatch(svg, /<(?:animate|animateMotion|animateTransform|set|script)\b/, `${name}: no SMIL and no script`);
      const cursors = pathsOf(svg).filter((path) => path.className === 'cursor');
      assert.equal(cursors.length, 1, `${name}: one cursor`);
      assert.equal(cursors[0].fill, palette.accent);

      const styles = [...svg.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1]);
      assert.equal(styles.length, 1, `${name}: one style sheet`);
      const { outside, blocks } = splitMedia(styles[0]);
      assert.doesNotMatch(outside, /animation|opacity|visibility|display|@keyframes/, `${name}: the resting state is the lit cursor`);
      assert.equal(blocks.length, 1);
      assert.match(blocks[0], /^@media \(prefers-reduced-motion: no-preference\)/);
      assert.match(blocks[0], /\.cursor\s*\{[^}]*animation:[^}]*infinite/);
      assert.match(blocks[0], /@keyframes [\w-]+\s*\{[^}]*opacity:\s*0/);
    }
  });
});
