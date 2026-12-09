/**
 * The brand's bitmap face: bold pixel lettering in the spirit of Amiga Topaz, IBM
 * VGA and Chicago, with 2-pixel vertical stems, 1-pixel horizontals and
 * proportional advances. It covers printable ASCII (0x20-0x7E) and turns text
 * into SVG path data, so no SVG ever needs a font. The "2" on the disk label is
 * this face's "2".
 *
 * Grid (in font pixels)
 *   Every glyph is a bitmap of HEIGHT rows: ASCENT rows above the baseline, which
 *   hold capitals, digits and ascenders (CAP_HEIGHT), and DESCENT rows below it.
 *   Lowercase letters are X_HEIGHT rows tall. A glyph is as wide as its ink (the
 *   space is the only empty glyph), and SPACING empty columns separate
 *   neighbours. One font pixel is `scale` user units.
 *
 * Unit discipline
 *   `scale` must be a positive integer, and `tracking`, `x` and `y` integers, so
 *   every edge lands on a whole user unit. `tracking` may be negative down to
 *   -scale * SPACING, where neighbours touch. measure, layout, bitmapPath and
 *   glyph throw a RangeError otherwise, and for any character without a glyph
 *   (non-ASCII text such as an em dash).
 *
 * measure(text, { scale = 1, tracking = 0 }) -> metrics
 *   metrics: { width, height, baseline, capHeight, xHeight, descent }, in user
 *   units. `width` runs from the left edge of the first glyph to the right edge
 *   of the last: scale * (glyph widths + SPACING between glyphs) plus `tracking`
 *   user units between glyphs. `height` is scale * HEIGHT, the line box;
 *   `baseline` is its distance from the top of the line box (scale * ASCENT).
 *   Empty text measures 0 wide.
 *
 * layout(text, { scale = 1, tracking = 0, x = 0, y = 0 }) -> metrics + { d }
 *   Sets the text with the top-left corner of its line box at (x, y); the
 *   baseline is at y + baseline. `d` is path data for all of its pixels: traced
 *   outlines (M, H, V and Z only, absolute, integer coordinates) whose holes run
 *   the other way, so the default nonzero fill rule paints them correctly and
 *   abutting pixels never show seams. Give it a single <path>.
 *
 * bitmapPath(rows, { scale = 1, x = 0, y = 0 }) -> d
 *   Traces any bitmap the same way, with its top-left corner at (x, y): `rows` is
 *   an array of equally long strings in which "#" marks a filled pixel and "."
 *   (or a space) an empty one; anything else throws a TypeError.
 *
 * glyph(char) -> { char, width, rows }
 *   A copy of the glyph bitmap: HEIGHT strings of `width` characters, "#" or ".".
 * hasGlyph(char) -> boolean
 * CHARSET  every character with a glyph, in code order (0x20-0x7E)
 * HEIGHT, ASCENT, DESCENT, CAP_HEIGHT, X_HEIGHT, SPACING  font metrics in font
 *   pixels
 */

export const ASCENT = 7;
export const DESCENT = 2;
export const HEIGHT = ASCENT + DESCENT;
export const CAP_HEIGHT = 7;
export const X_HEIGHT = 5;
export const SPACING = 1;

// Each entry: the row of its first line (0 is the cap line, ASCENT the first row
// below the baseline), then the rows. Missing rows above and below are empty.
// The x-height starts at row ASCENT - X_HEIGHT = 2.
const SOURCE = {
  ' ': [0, '...'],
  '!': [0, '##', '##', '##', '##', '##', '..', '##'],
  '"': [0, '##.##', '##.##'],
  '#': [0, '.##.##.', '.##.##.', '#######', '.##.##.', '#######', '.##.##.', '.##.##.'],
  '$': [0, '..##..', '.#####', '##....', '.####.', '....##', '#####.', '..##..'],
  '%': [0, '##....##', '##...##.', '....##..', '...##...', '..##....', '.##...##', '##....##'],
  '&': [0, '.###...', '##.##..', '.###...', '.###.##', '##.###.', '##..##.', '.###.##'],
  "'": [0, '##', '##'],
  '(': [0, '..##', '.##.', '##..', '##..', '##..', '##..', '##..', '.##.', '..##'],
  ')': [0, '##..', '.##.', '..##', '..##', '..##', '..##', '..##', '.##.', '##..'],
  '*': [1, '##..##', '.####.', '######', '.####.', '##..##'],
  '+': [1, '..##..', '..##..', '######', '..##..', '..##..'],
  ',': [5, '.##', '.##', '##.'],
  '-': [4, '#####'],
  '.': [5, '##', '##'],
  '/': [0, '....##', '....##', '...##.', '..##..', '.##...', '##....', '##....'],
  '0': [0, '.####.', '##..##', '##.###', '###.##', '##..##', '##..##', '.####.'],
  '1': [0, '.##.', '###.', '.##.', '.##.', '.##.', '.##.', '####'],
  '2': [0, '.####.', '##..##', '....##', '...##.', '..##..', '.##...', '######'],
  '3': [0, '.####.', '##..##', '....##', '..###.', '....##', '##..##', '.####.'],
  '4': [0, '...##.', '..###.', '.####.', '##.##.', '######', '...##.', '...##.'],
  '5': [0, '######', '##....', '#####.', '....##', '....##', '##..##', '.####.'],
  '6': [0, '..###.', '.##...', '##....', '#####.', '##..##', '##..##', '.####.'],
  '7': [0, '######', '....##', '...##.', '..##..', '..##..', '..##..', '..##..'],
  '8': [0, '.####.', '##..##', '##..##', '.####.', '##..##', '##..##', '.####.'],
  '9': [0, '.####.', '##..##', '##..##', '.#####', '....##', '...##.', '.###..'],
  ':': [2, '##', '##', '..', '##', '##'],
  ';': [2, '.##', '.##', '...', '.##', '.##', '##.'],
  '<': [0, '...##', '..##.', '.##..', '##...', '.##..', '..##.', '...##'],
  '=': [2, '######', '......', '######'],
  '>': [0, '##...', '.##..', '..##.', '...##', '..##.', '.##..', '##...'],
  '?': [0, '.####.', '##..##', '....##', '...##.', '..##..', '......', '..##..'],
  '@': [0, '.#####.', '##...##', '##.####', '##.##.#', '##.####', '##.....', '.#####.'],
  A: [0, '..##..', '.####.', '##..##', '##..##', '######', '##..##', '##..##'],
  B: [0, '#####.', '##..##', '##..##', '#####.', '##..##', '##..##', '#####.'],
  C: [0, '.####.', '##..##', '##....', '##....', '##....', '##..##', '.####.'],
  D: [0, '####..', '##.##.', '##..##', '##..##', '##..##', '##.##.', '####..'],
  E: [0, '######', '##....', '##....', '#####.', '##....', '##....', '######'],
  F: [0, '######', '##....', '##....', '#####.', '##....', '##....', '##....'],
  G: [0, '.####.', '##..##', '##....', '##.###', '##..##', '##..##', '.#####'],
  H: [0, '##..##', '##..##', '##..##', '######', '##..##', '##..##', '##..##'],
  I: [0, '####', '.##.', '.##.', '.##.', '.##.', '.##.', '####'],
  J: [0, '....##', '....##', '....##', '....##', '##..##', '##..##', '.####.'],
  K: [0, '##..##', '##.##.', '####..', '###...', '####..', '##.##.', '##..##'],
  L: [0, '##....', '##....', '##....', '##....', '##....', '##....', '######'],
  M: [0, '##...##', '###.###', '#######', '##.#.##', '##...##', '##...##', '##...##'],
  N: [0, '##..##', '###.##', '######', '##.###', '##..##', '##..##', '##..##'],
  O: [0, '.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  P: [0, '#####.', '##..##', '##..##', '#####.', '##....', '##....', '##....'],
  Q: [0, '.####.', '##..##', '##..##', '##..##', '##..##', '##.##.', '.##.##'],
  R: [0, '#####.', '##..##', '##..##', '#####.', '##.##.', '##..##', '##..##'],
  S: [0, '.####.', '##..##', '##....', '.####.', '....##', '##..##', '.####.'],
  T: [0, '######', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..'],
  U: [0, '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  V: [0, '##..##', '##..##', '##..##', '##..##', '##..##', '.####.', '..##..'],
  W: [0, '##...##', '##...##', '##...##', '##.#.##', '#######', '###.###', '##...##'],
  X: [0, '##..##', '##..##', '.####.', '..##..', '.####.', '##..##', '##..##'],
  Y: [0, '##..##', '##..##', '##..##', '.####.', '..##..', '..##..', '..##..'],
  Z: [0, '######', '....##', '...##.', '..##..', '.##...', '##....', '######'],
  '[': [0, '####', '##..', '##..', '##..', '##..', '##..', '##..', '##..', '####'],
  '\\': [0, '##....', '##....', '.##...', '..##..', '...##.', '....##', '....##'],
  ']': [0, '####', '..##', '..##', '..##', '..##', '..##', '..##', '..##', '####'],
  '^': [0, '..##..', '.####.', '##..##'],
  _: [8, '######'],
  '`': [0, '##.', '.##'],
  a: [2, '.####.', '....##', '.#####', '##..##', '.#####'],
  b: [0, '##....', '##....', '#####.', '##..##', '##..##', '##..##', '#####.'],
  c: [2, '.#####', '##....', '##....', '##....', '.#####'],
  d: [0, '....##', '....##', '.#####', '##..##', '##..##', '##..##', '.#####'],
  e: [2, '.####.', '##..##', '######', '##....', '.####.'],
  f: [0, '..###', '.##..', '####.', '.##..', '.##..', '.##..', '.##..'],
  g: [2, '.#####', '##..##', '##..##', '##..##', '.#####', '....##', '#####.'],
  h: [0, '##....', '##....', '#####.', '##..##', '##..##', '##..##', '##..##'],
  i: [0, '##', '..', '##', '##', '##', '##', '##'],
  j: [0, '..##', '....', '..##', '..##', '..##', '..##', '..##', '..##', '###.'],
  k: [0, '##....', '##....', '##..##', '##.##.', '####..', '##.##.', '##..##'],
  l: [0, '##', '##', '##', '##', '##', '##', '##'],
  m: [2, '#######.', '##.##.##', '##.##.##', '##.##.##', '##.##.##'],
  n: [2, '#####.', '##..##', '##..##', '##..##', '##..##'],
  o: [2, '.####.', '##..##', '##..##', '##..##', '.####.'],
  p: [2, '#####.', '##..##', '##..##', '##..##', '#####.', '##....', '##....'],
  q: [2, '.#####', '##..##', '##..##', '##..##', '.#####', '....##', '....##'],
  r: [2, '#####.', '##..##', '##....', '##....', '##....'],
  s: [2, '.#####', '##....', '.####.', '....##', '#####.'],
  t: [1, '.##..', '#####', '.##..', '.##..', '.##..', '..###'],
  u: [2, '##..##', '##..##', '##..##', '##..##', '.#####'],
  v: [2, '##..##', '##..##', '##..##', '.####.', '..##..'],
  w: [2, '##...##', '##...##', '##.#.##', '#######', '.##.##.'],
  x: [2, '##..##', '.####.', '..##..', '.####.', '##..##'],
  y: [2, '##..##', '##..##', '##..##', '##..##', '.#####', '....##', '#####.'],
  z: [2, '######', '...##.', '..##..', '.##...', '######'],
  '{': [0, '..##', '.##.', '.##.', '.##.', '##..', '.##.', '.##.', '.##.', '..##'],
  '|': [0, '##', '##', '##', '##', '##', '##', '##', '##', '##'],
  '}': [0, '##..', '.##.', '.##.', '.##.', '..##', '.##.', '.##.', '.##.', '##..'],
  '~': [3, '.###.##', '##.###.'],
};

function buildGlyphs() {
  const glyphs = new Map();
  for (const [char, [top, ...given]] of Object.entries(SOURCE)) {
    const width = given[0].length;
    if (given.some((row) => row.length !== width || /[^#.]/.test(row))) throw new Error(`pixelfont: glyph "${char}" has ragged or invalid rows`);
    if (top + given.length > HEIGHT) throw new Error(`pixelfont: glyph "${char}" is taller than ${HEIGHT} rows`);
    const empty = '.'.repeat(width);
    const rows = Array.from({ length: HEIGHT }, (_, row) => given[row - top] ?? empty);
    glyphs.set(char, Object.freeze({ char, width, rows: Object.freeze(rows) }));
  }
  return glyphs;
}

const GLYPHS = buildGlyphs();

export const CHARSET = [...GLYPHS.keys()].sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0)).join('');

export function hasGlyph(char) {
  return GLYPHS.has(char);
}

function lookup(char) {
  const found = GLYPHS.get(char);
  if (!found) {
    const code = char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
    throw new RangeError(`pixelfont: no glyph for "${char}" (U+${code}); the font covers printable ASCII`);
  }
  return found;
}

export function glyph(char) {
  const found = lookup(char);
  return { char: found.char, width: found.width, rows: [...found.rows] };
}

function requireInteger(name, value, { positive = false } = {}) {
  if (!Number.isInteger(value) || (positive && value < 1)) {
    throw new RangeError(`pixelfont: ${name} must be ${positive ? 'a positive integer' : 'an integer'}, got ${value}`);
  }
}

export function measure(text, { scale = 1, tracking = 0 } = {}) {
  requireInteger('scale', scale, { positive: true });
  requireInteger('tracking', tracking);
  if (tracking < -scale * SPACING) {
    throw new RangeError(`pixelfont: tracking must be at least ${-scale * SPACING} at scale ${scale}, or glyphs overlap; got ${tracking}`);
  }
  const chars = [...String(text)];
  let pixels = 0;
  for (const char of chars) pixels += lookup(char).width;
  const gaps = Math.max(chars.length - 1, 0);
  return {
    width: chars.length === 0 ? 0 : scale * (pixels + SPACING * gaps) + tracking * gaps,
    height: scale * HEIGHT,
    baseline: scale * ASCENT,
    capHeight: scale * CAP_HEIGHT,
    xHeight: scale * X_HEIGHT,
    descent: scale * DESCENT,
  };
}

// ---------------------------------------------------------------------------
// Outline tracing. Pixels are unit squares on an integer grid. Every edge
// between a filled and an empty pixel becomes a boundary edge, directed so that
// the filled side is on its right (clockwise outlines, counter-clockwise holes,
// with y pointing down). Edges are chained into loops; where two pixels touch
// only at a corner, the loop turns right and so stays with its own pixel. Each
// loop starts at its top-left vertex, which is always a corner, so the output
// is deterministic and holds corners only.

const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up

/** A grid of user-unit cells, filled by painting bitmaps into it. */
function grid(width, height) {
  return { width, height, cells: new Uint8Array(width * height) };
}

/** Paints bitmap rows ("#" filled) with each pixel scale x scale cells, top-left at (left, top). */
function paint(target, rows, left, top, scale) {
  rows.forEach((row, ry) => {
    for (let rx = 0; rx < row.length; rx++) {
      if (row[rx] !== '#') continue;
      const x0 = left + rx * scale;
      for (let dy = 0; dy < scale; dy++) {
        const start = (top + ry * scale + dy) * target.width + x0;
        target.cells.fill(1, start, start + scale);
      }
    }
  });
}

function traceLoops({ width, height, cells }) {
  const stride = width + 1;
  const outgoing = new Map(); // vertex index -> directions of the boundary edges leaving it
  const at = (x, y) => x >= 0 && y >= 0 && x < width && y < height && cells[y * width + x] === 1;
  const add = (x, y, direction) => {
    const key = y * stride + x;
    if (!outgoing.has(key)) outgoing.set(key, []);
    outgoing.get(key).push(direction);
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!at(x, y)) continue;
      if (!at(x, y - 1)) add(x, y, 0);
      if (!at(x + 1, y)) add(x + 1, y, 1);
      if (!at(x, y + 1)) add(x + 1, y + 1, 2);
      if (!at(x - 1, y)) add(x, y + 1, 3);
    }
  }
  const used = new Set();
  const loops = [];
  for (const start of [...outgoing.keys()].sort((a, b) => a - b)) {
    for (const firstDirection of outgoing.get(start)) {
      if (used.has(start * 4 + firstDirection)) continue;
      const corners = [];
      let key = start;
      let direction = firstDirection;
      let previous = -1;
      for (;;) {
        used.add(key * 4 + direction);
        if (direction !== previous) corners.push([key % stride, Math.floor(key / stride)]);
        previous = direction;
        key += STEP[direction][1] * stride + STEP[direction][0];
        const choices = outgoing.get(key);
        // Prefer a right turn, then straight on, then a left turn.
        const next = [(direction + 1) % 4, direction, (direction + 3) % 4].find((turn) => choices.includes(turn));
        if (key === start && next === firstDirection) break;
        if (next === undefined || used.has(key * 4 + next)) throw new Error('pixelfont: outline tracing failed');
        direction = next;
      }
      loops.push(corners);
    }
  }
  return loops;
}

/** Path data for traced loops: M to the first corner, then alternating H and V; Z closes the last side. */
function toPath(loops, offsetX, offsetY) {
  let d = '';
  for (const loop of loops) {
    d += `M${loop[0][0] + offsetX} ${loop[0][1] + offsetY}`;
    for (let i = 1; i < loop.length; i++) {
      d += loop[i][0] !== loop[i - 1][0] ? `H${loop[i][0] + offsetX}` : `V${loop[i][1] + offsetY}`;
    }
    d += 'Z';
  }
  return d;
}

export function bitmapPath(rows, { scale = 1, x = 0, y = 0 } = {}) {
  requireInteger('scale', scale, { positive: true });
  requireInteger('x', x);
  requireInteger('y', y);
  if (!Array.isArray(rows) || rows.some((row) => typeof row !== 'string' || row.length !== rows[0].length || /[^#. ]/.test(row))) {
    throw new TypeError('pixelfont: bitmapPath needs an array of equally long strings of "#", "." and " "');
  }
  const target = grid((rows[0]?.length ?? 0) * scale, rows.length * scale);
  paint(target, rows, 0, 0, scale);
  return toPath(traceLoops(target), x, y);
}

export function layout(text, { scale = 1, tracking = 0, x = 0, y = 0 } = {}) {
  requireInteger('x', x);
  requireInteger('y', y);
  const metrics = measure(text, { scale, tracking });
  const target = grid(metrics.width, metrics.height);
  let left = 0;
  for (const char of String(text)) {
    const { rows, width } = lookup(char);
    paint(target, rows, left, 0, scale);
    left += scale * (width + SPACING) + tracking;
  }
  return { ...metrics, d: toPath(traceLoops(target), x, y) };
}
