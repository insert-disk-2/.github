/**
 * The brand marks as SVG fragments: the floppy-disk "2" icon, the avatar tile,
 * the "Insert Disk 2_" wordmark and the lockups. Every mark is built from the
 * palette (palette.mjs), the pixel face (pixelfont.mjs) and one geometry on an
 * integer grid: at `unit` u the icon is 32u square, and one pixel of the face
 * is FONT_SCALE * u = 2u, in the label's "2" and in the wordmark alike. Compose
 * with these marks; don't redraw them.
 *
 * Options shared by all marks
 *   unit   positive integer scale (default 1). Every edge lies on a multiple of
 *          `unit`, so a mark placed at an integer position stays on the grid.
 *   x, y   integer position of the mark's top-left corner (default 0, 0)
 *   theme  'light' (for light backgrounds: ink lettering) or 'dark' (for dark
 *          backgrounds: paper lettering); default 'light'. The icon and the
 *          avatar are the same in both: one file works on #ffffff and #0d1117.
 *
 * Result of every mark: { svg, width, height, layers, ... }
 *   svg     markup for the inside of an <svg>: paths only, one per colour, plus
 *           the cursor; no root, ids, styles, transforms or filters
 *   width, height  the mark's size in user units (it is cropped to its ink)
 *   layers  the paths in paint order as { fill, d, box, className }, where box
 *           is the { x, y, width, height } they stay within; give the layers of
 *           several marks to merge() to draw them together
 *
 * icon({ unit, x, y, theme, small = false })
 *   The disk, 32u square: a chamfered top-right corner, the metal shutter with
 *   its slot at the top, and a light label carrying one "2". `small` is the
 *   favicon cut for 16 to 32 px: without the label's rounded corners and with a
 *   square slot, every edge but the corner arcs and the chamfer on an even unit,
 *   so at 32u it renders pixel-exact at 16 and 32 px.
 * avatar({ unit, x, y, theme })
 *   The icon centred on a solid 48u square tile of `screen`. The disk sits
 *   inside the tile's inscribed circle, so round crops (Discord, Bluesky,
 *   YouTube) keep all of it.
 * wordmark({ unit, x, y, theme, cursor = true })
 *   "Insert Disk 2" followed by the underscore cursor: a block in `accent` as
 *   wide as a digit, in the two rows under the baseline. The cursor is its own
 *   path with class "cursor"; animate it with CSS inside
 *   @media (prefers-reduced-motion: no-preference) so that static renders show
 *   it. The result also has `textWidth` (the width without the cursor), and
 *   `capHeight` and `baseline`, both measured down from y.
 * lockup({ unit, x, y, theme, games = false, cursor = true })
 *   The icon, then 10u of space, then the wordmark with its capitals centred
 *   on the icon; 32u tall. With `games`, the wordmark's cap line meets the top
 *   of the shutter and "G A M E S" (capitals at half the wordmark's pixel size,
 *   with gaps about a letter wide) stands beneath it, its baseline on the
 *   bottom of the label: the full studio name, "Insert Disk 2 Games".
 * gamesLockup(options)  lockup({ ...options, games: true })
 * merge(layers) -> svg
 *   Draws layers with one <path> per fill: a layer joins an earlier path of its
 *   fill when that changes nothing that is painted over it, so overlapping
 *   colours keep their order. A layer with a className, or without a box, is
 *   never moved and stays its own path when other paths lie in between.
 *
 * Geometry, for construction drawings and clear space, in units at unit 1
 *   ICON_SIZE (32), AVATAR_SIZE (48), FONT_SCALE (2 units per font pixel),
 *   LOCKUP_GAP (10)
 *   iconGeometry({ small }) -> { size, radius, chamfer, labelRadius, shutter,
 *     slot, label, digit }: radius rounds every corner of the body, including
 *     both ends of the chamfer; shutter, slot, label and digit (the cap box of
 *     the "2") are { x, y, width, height }.
 */

import { attrs, num } from './svg.mjs';
import { palette, theme as themeColors } from './palette.mjs';
import { layout, measure, SPACING } from './pixelfont.mjs';

export const ICON_SIZE = 32;
export const AVATAR_SIZE = 48;
export const FONT_SCALE = 2;
export const LOCKUP_GAP = 10;

const WORDMARK_TEXT = 'Insert Disk 2';
const GAMES_TEXT = 'GAMES';

// The disk on a 32-unit grid: a 2-unit frame around the shutter and the label,
// a chamfer of a quarter of the side, and the "2" centred on the label with
// 2 units above and below it. The shutter is half as wide as the disk. Its slot
// lies on the axis of the label and the "2", in both cuts, which puts it right
// of the shutter's centre as on a closed 3.5" disk.
const ICON = {
  full: {
    size: 32,
    radius: 2,
    chamfer: 8,
    labelRadius: 1,
    shutter: { x: 6, y: 2, width: 16, height: 8 },
    slot: { x: 14, y: 3, width: 4, height: 6 },
    label: { x: 2, y: 12, width: 28, height: 18 },
  },
  small: {
    size: 32,
    radius: 2,
    chamfer: 8,
    labelRadius: 0,
    shutter: { x: 6, y: 2, width: 16, height: 8 },
    slot: { x: 14, y: 4, width: 4, height: 4 },
    label: { x: 2, y: 12, width: 28, height: 18 },
  },
};

// The cursor fills the two font rows below the baseline (rows 7 and 8).
const CURSOR = { row: 7, rows: 2 };

// "G A M E S": the wordmark's cap line at the top of the shutter, the subline's
// baseline at the bottom of the label, set at 1 unit per font pixel and tracked
// by 6 units, which with the face's own spacing makes gaps about a letter wide.
const GAMES = { top: 2, baseline: 30, scale: 1, tracking: 6 };

function requireInteger(name, value, { positive = false } = {}) {
  if (!Number.isInteger(value) || (positive && value < 1)) {
    throw new RangeError(`marks: ${name} must be ${positive ? 'a positive integer' : 'an integer'}, got ${value}`);
  }
}

function validate({ unit, x, y, theme }) {
  requireInteger('unit', unit, { positive: true });
  requireInteger('x', x);
  requireInteger('y', y);
  return themeColors(theme);
}

// ---------------------------------------------------------------------------
// Shapes

function rect({ x, y, width, height }) {
  return `M${num(x)} ${num(y)}H${num(x + width)}V${num(y + height)}H${num(x)}Z`;
}

/**
 * A clockwise convex polygon with every corner rounded to radius r: each corner
 * becomes an arc tangent to both of its sides.
 */
function roundedPolygon(points, r) {
  const corners = points.map((point, index) => {
    const toward = (target) => {
      const dx = target[0] - point[0];
      const dy = target[1] - point[1];
      const length = Math.hypot(dx, dy);
      return [dx / length, dy / length];
    };
    const a = toward(points[(index + points.length - 1) % points.length]);
    const b = toward(points[(index + 1) % points.length]);
    const tangent = r / Math.tan(Math.acos(a[0] * b[0] + a[1] * b[1]) / 2);
    return {
      start: [point[0] + a[0] * tangent, point[1] + a[1] * tangent],
      end: [point[0] + b[0] * tangent, point[1] + b[1] * tangent],
    };
  });
  const at = ([px, py]) => `${num(px)} ${num(py)}`;
  let d = `M${at(corners[0].end)}`;
  for (let i = 1; i <= corners.length; i++) {
    const corner = corners[i % corners.length];
    d += `L${at(corner.start)}A${num(r)} ${num(r)} 0 0 1 ${at(corner.end)}`;
  }
  return `${d}Z`;
}

function roundedRect(box, r) {
  if (r <= 0) return rect(box);
  const { x, y, width, height } = box;
  return roundedPolygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], r);
}

/** The disk outline: a square whose top-right corner is cut at 45 degrees. */
function diskBody({ x, y, width: size }, r, chamfer) {
  return roundedPolygon([[x, y], [x + size - chamfer, y], [x + size, y + chamfer], [x + size, y + size], [x, y + size]], r);
}

function place(box, unit, x, y) {
  return { x: x + box.x * unit, y: y + box.y * unit, width: box.width * unit, height: box.height * unit };
}

function textLayer(fill, text, x, y) {
  return { fill, d: text.d, box: { x, y, width: text.width, height: text.height } };
}

// ---------------------------------------------------------------------------
// Merging

function overlaps(a, b) {
  if (!a || !b) return true;
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

export function merge(layers) {
  const groups = [];
  const clear = (boxes, painted) => painted.every((other) => other.boxes.every((b) => boxes.every((box) => !overlaps(box, b))));
  for (const layer of layers) {
    let target = null;
    if (!layer.className) {
      for (let i = groups.length - 1; i >= 0 && !target; i--) {
        const group = groups[i];
        if (group.className || group.fill !== layer.fill) continue;
        const later = groups.slice(i + 1);
        if (clear([layer.box], later)) {
          // Painting the layer earlier, with the group, hides it under nothing.
          target = group;
        } else if (clear(group.boxes, later)) {
          // Painting the group later, with the layer, covers nothing.
          groups.splice(i, 1);
          groups.push(group);
          target = group;
        }
      }
    }
    if (target) {
      target.ds.push(layer.d);
      target.boxes.push(layer.box);
    } else {
      groups.push({ fill: layer.fill, className: layer.className, ds: [layer.d], boxes: [layer.box] });
    }
  }
  return groups.map((group) => `<path${attrs({ class: group.className, fill: group.fill, d: group.ds.join('') })}/>`).join('\n');
}

function result(layers, width, height, extra = {}) {
  return { svg: merge(layers), width, height, layers, ...extra };
}

// ---------------------------------------------------------------------------
// Marks

export function iconGeometry({ small = false } = {}) {
  const g = small ? ICON.small : ICON.full;
  const digit = measure('2', { scale: FONT_SCALE });
  return structuredClone({
    ...g,
    digit: {
      x: g.label.x + (g.label.width - digit.width) / 2,
      y: g.label.y + (g.label.height - digit.capHeight) / 2,
      width: digit.width,
      height: digit.capHeight,
    },
  });
}

function iconLayers({ unit, x, y, small }) {
  const g = iconGeometry({ small });
  const body = place({ x: 0, y: 0, width: g.size, height: g.size }, unit, x, y);
  const shutter = place(g.shutter, unit, x, y);
  const slot = place(g.slot, unit, x, y);
  const label = place(g.label, unit, x, y);
  const digit = place(g.digit, unit, x, y);
  // The slot is painted after the label (they never overlap), so that it can
  // share one path with the "2" when both are ink.
  return [
    { fill: palette.disk, d: diskBody(body, g.radius * unit, g.chamfer * unit), box: body },
    { fill: palette.shutter, d: rect(shutter), box: shutter },
    { fill: palette.label, d: roundedRect(label, g.labelRadius * unit), box: label },
    { fill: palette.slot, d: rect(slot), box: slot },
    { fill: palette.ink, d: layout('2', { scale: FONT_SCALE * unit, x: digit.x, y: digit.y }).d, box: digit },
  ];
}

export function icon({ unit = 1, x = 0, y = 0, theme = 'light', small = false } = {}) {
  validate({ unit, x, y, theme });
  const size = ICON_SIZE * unit;
  return result(iconLayers({ unit, x, y, small }), size, size);
}

export function avatar({ unit = 1, x = 0, y = 0, theme = 'light' } = {}) {
  validate({ unit, x, y, theme });
  const tile = { x, y, width: AVATAR_SIZE * unit, height: AVATAR_SIZE * unit };
  const inset = ((AVATAR_SIZE - ICON_SIZE) / 2) * unit;
  return result([
    { fill: palette.screen, d: rect(tile), box: tile },
    ...iconLayers({ unit, x: x + inset, y: y + inset, small: false }),
  ], tile.width, tile.height);
}

function wordmarkParts({ unit, x, y, colors, cursor }) {
  const scale = FONT_SCALE * unit;
  const text = layout(WORDMARK_TEXT, { scale, x, y });
  const layers = [textLayer(colors.ink, text, x, y)];
  let width = text.width;
  if (cursor) {
    const box = {
      x: x + text.width + SPACING * scale,
      y: y + CURSOR.row * scale,
      width: measure('2', { scale }).width,
      height: CURSOR.rows * scale,
    };
    layers.push({ fill: colors.accent, className: 'cursor', d: rect(box), box });
    width = box.x + box.width - x;
  }
  return { layers, width, height: text.height, textWidth: text.width, baseline: text.baseline, capHeight: text.capHeight };
}

export function wordmark({ unit = 1, x = 0, y = 0, theme = 'light', cursor = true } = {}) {
  const colors = validate({ unit, x, y, theme });
  const { layers, width, height, ...metrics } = wordmarkParts({ unit, x, y, colors, cursor });
  return result(layers, width, height, metrics);
}

export function lockup({ unit = 1, x = 0, y = 0, theme = 'light', games = false, cursor = true } = {}) {
  const colors = validate({ unit, x, y, theme });
  const textX = x + (ICON_SIZE + LOCKUP_GAP) * unit;
  const layers = iconLayers({ unit, x, y, small: false });
  let textRight;
  if (!games) {
    const top = (ICON_SIZE - measure(WORDMARK_TEXT, { scale: FONT_SCALE }).capHeight) / 2;
    const mark = wordmarkParts({ unit, x: textX, y: y + top * unit, colors, cursor });
    layers.push(...mark.layers);
    textRight = textX + mark.width;
  } else {
    const mark = wordmarkParts({ unit, x: textX, y: y + GAMES.top * unit, colors, cursor });
    const sublineY = y + (GAMES.baseline - measure(GAMES_TEXT, { scale: GAMES.scale }).baseline) * unit;
    const subline = layout(GAMES_TEXT, { scale: GAMES.scale * unit, tracking: GAMES.tracking * unit, x: textX, y: sublineY });
    const [text, ...rest] = mark.layers;
    layers.push(text, textLayer(colors.ink, subline, textX, sublineY), ...rest);
    textRight = textX + Math.max(mark.width, subline.width);
  }
  return result(layers, textRight - x, ICON_SIZE * unit);
}

export function gamesLockup(options = {}) {
  return lockup({ ...options, games: true });
}
