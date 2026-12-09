// The figures of the brand guide (brand/README.md), written to brand/guide/:
// the palette, a specimen of the pixel face, the icon's construction with its
// anchors and clear space, and every mark at its minimum size. A figure is 800
// user units wide at one unit per CSS pixel, so a README column shows it at or
// near its own size. Lettering comes from tools/lib/pixelfont.mjs at whole
// scales, marks from tools/lib/marks.mjs at whole units, and every position is
// a whole number, so straight edges land on whole pixels.
//
// Light and dark variants exist only where lettering or rules sit on the page:
// - palette.svg is one file. Each swatch carries its own lettering, and a
//   swatch that would vanish on one GitHub background is framed by a hairline
//   that shows there.
// - specimen-*.svg, construction-*.svg and sizes-*.svg come as -light (for
//   light backgrounds) and -dark (for dark backgrounds), like the marks.

import { avatar, AVATAR_SIZE, FONT_SCALE, gamesLockup, icon, iconGeometry, ICON_SIZE, lockup, merge, wordmark } from '../lib/marks.mjs';
import { contrast, palette, theme } from '../lib/palette.mjs';
import { ASCENT, DESCENT, HEIGHT, layout, measure, X_HEIGHT } from '../lib/pixelfont.mjs';
import { num, svgDocument } from '../lib/svg.mjs';

const WIDTH = 800;
const NAME = 'Insert Disk 2';

// Labels are set at the wordmark's own pixel size at unit 1: 2 px per font
// pixel. A label of two lines puts the second LINE px below the first.
const LABEL = FONT_SCALE;
const CAP = measure('X', { scale: LABEL }).capHeight;
const LINE = 24;

// The clear space around every mark: a quarter of the icon, the size of its
// chamfer. The avatar tile is exactly the icon plus this space.
const CLEAR = iconGeometry().chamfer;
if (CLEAR * 2 + ICON_SIZE !== AVATAR_SIZE) throw new Error('guide: the avatar tile is no longer the icon plus its clear space');

/**
 * Colours for one theme: lettering, secondary lettering and accent, plus rules
 * (guide lines, about as quiet as GitHub's own borders) and grid dots, which
 * are single pixels and so need a little more contrast than a line.
 */
function colors(name) {
  const { ink, muted, accent } = theme(name);
  return name === 'light'
    ? { ink, muted, accent, rule: palette.shutter, dot: palette.paperMuted }
    : { ink, muted, accent, rule: palette.inkMuted, dot: palette.inkMuted };
}

function rect(x, y, width, height) {
  return `M${x} ${y}H${x + width}V${y + height}H${x}Z`;
}

function roundedRect({ x, y, width, height }, r) {
  const right = x + width;
  const bottom = y + height;
  return `M${num(x + r)} ${num(y)}H${num(right - r)}A${num(r)} ${num(r)} 0 0 1 ${num(right)} ${num(y + r)}`
    + `V${num(bottom - r)}A${num(r)} ${num(r)} 0 0 1 ${num(right - r)} ${num(bottom)}`
    + `H${num(x + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x)} ${num(bottom - r)}`
    + `V${num(y + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x + r)} ${num(y)}Z`;
}

function box(x, y, width, height) {
  return { x, y, width, height };
}

/**
 * Lettering as a layer for merge(). (x, y) is the top-left corner of the line
 * box, or with `align: 'right'` its top-right corner.
 */
function lettering(fill, text, x, y, { scale = LABEL, align = 'left' } = {}) {
  const left = align === 'right' ? x - measure(text, { scale }).width : x;
  const set = layout(text, { scale, x: left, y });
  return { fill, d: set.d, box: box(left, y, set.width, set.height) };
}

function figure({ height, title, layers, extra = [] }) {
  return svgDocument({ width: WIDTH, height, title, body: [merge(layers), ...extra] });
}

// ---------------------------------------------------------------------------
// Palette: one swatch per colour, with the roles that share it. The rows hold
// the colours of the marks, the lettering, and GitHub's two page colours.

const SWATCH = { gap: 16, radius: 8, pad: 16 };
// Below this contrast, a swatch melts into a page of that colour.
const VANISHES = 1.3;
const SWATCH_ROWS = [
  { height: 112, swatches: [['disk'], ['shutter'], ['screen'], ['accent']] },
  { height: 112, swatches: [['ink', 'slot'], ['inkMuted'], ['paperMuted'], ['paper', 'label']] },
  { height: 64, swatches: [['bgLight'], ['bgDark']] },
];

function swatchLayers(roles, area) {
  const fill = palette[roles[0]];
  for (const role of roles) {
    if (palette[role] !== fill) throw new Error(`guide: ${role} no longer shares ${roles[0]}'s colour; give it its own swatch`);
  }
  const text = contrast(palette.ink, fill) >= contrast(palette.paper, fill) ? palette.ink : palette.paper;
  // A swatch that almost matches one of GitHub's backgrounds gets a hairline
  // that shows on that background: grey around the white ones, slate around
  // the near-black ones.
  const frame = contrast(fill, palette.bgLight) < VANISHES ? palette.shutter : contrast(fill, palette.bgDark) < VANISHES ? palette.inkMuted : null;
  const layers = frame
    ? [
        { fill: frame, d: roundedRect(area, SWATCH.radius), box: area },
        { fill, d: roundedRect(box(area.x + 1, area.y + 1, area.width - 2, area.height - 2), SWATCH.radius - 1), box: area },
      ]
    : [{ fill, d: roundedRect(area, SWATCH.radius), box: area }];
  const name = roles.join(' / ');
  const hex = fill.toUpperCase();
  const left = area.x + SWATCH.pad;
  if (area.height >= 96) {
    layers.push(
      lettering(text, name, left, area.y + SWATCH.pad),
      lettering(text, hex, left, area.y + area.height - SWATCH.pad - CAP),
    );
  } else {
    const top = area.y + (area.height - CAP) / 2;
    layers.push(
      lettering(text, name, left, top),
      lettering(text, hex, area.x + area.width - SWATCH.pad, top, { align: 'right' }),
    );
  }
  return layers;
}

function paletteFigure() {
  const shown = SWATCH_ROWS.flatMap((row) => row.swatches.flat());
  const missing = Object.keys(palette).filter((role) => !shown.includes(role));
  if (missing.length > 0) throw new Error(`guide: no swatch shows ${missing.join(', ')}; add them to SWATCH_ROWS`);
  const layers = [];
  let y = 0;
  for (const row of SWATCH_ROWS) {
    const count = row.swatches.length;
    const width = (WIDTH - SWATCH.gap * (count - 1)) / count;
    if (!Number.isInteger(width)) throw new Error('guide: swatches must have a whole width');
    row.swatches.forEach((roles, index) => {
      layers.push(...swatchLayers(roles, box(index * (width + SWATCH.gap), y, width, row.height)));
    });
    y += row.height + SWATCH.gap;
  }
  const listed = Object.entries(palette).map(([role, hex]) => `${role} ${hex}`).join(', ');
  return figure({ height: y - SWATCH.gap, title: `${NAME} palette: ${listed}`, layers });
}

// ---------------------------------------------------------------------------
// Specimen: a word set large on the face's guide lines, which a small table
// at their ends names and measures in pixels of the face; then the whole
// character set, and a line at label size.

const SPECIMEN = { word: 'Floppy', scale: 12, set: 3, top: 10, lineEnd: 584, gap: 40, leading: 12, bottom: 2 };
const CHARACTER_ROWS = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789', '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'];
const SAMPLE_LINE = 'Too many game ideas, never enough free cycles.';

function specimenFigure(name) {
  const c = colors(name);
  const { word, scale, set, top, lineEnd, gap, leading, bottom } = SPECIMEN;
  const layers = [];
  // Each guide line is the row of pixels just outside the zone it bounds.
  const guides = [
    { label: 'CAP HEIGHT', value: String(ASCENT), y: top - 1, fill: c.rule },
    { label: 'X-HEIGHT', value: String(X_HEIGHT), y: top + (ASCENT - X_HEIGHT) * scale - 1, fill: c.rule },
    { label: 'BASELINE', value: '', y: top + ASCENT * scale, fill: c.accent },
    { label: 'DESCENDER', value: String(DESCENT), y: top + HEIGHT * scale, fill: c.rule },
  ];
  for (const guide of guides) {
    const labelX = lineEnd + 16;
    const labelY = guide.y - Math.floor(CAP / 2);
    layers.push({ fill: guide.fill, d: rect(0, guide.y, lineEnd, 1), box: box(0, guide.y, lineEnd, 1) });
    layers.push(lettering(c.muted, guide.label, labelX, labelY));
    if (guide.value) {
      // Set where it would stand in "LABEL value", in its own colour.
      const valueX = labelX + measure(`${guide.label} ${guide.value}`, { scale: LABEL }).width - measure(guide.value, { scale: LABEL }).width;
      layers.push(lettering(c.ink, guide.value, valueX, labelY));
    }
  }
  layers.push(lettering(c.ink, word, 0, top, { scale }));

  let y = top + HEIGHT * scale + gap;
  const lineHeight = measure('X', { scale: set }).height;
  for (const row of CHARACTER_ROWS) {
    layers.push(lettering(c.ink, row, 0, y, { scale: set }));
    y += lineHeight + leading;
  }
  y += gap - leading;
  layers.push(lettering(c.muted, SAMPLE_LINE, 0, y));
  const height = y + measure(SAMPLE_LINE, { scale: LABEL }).height + bottom;
  return figure({
    height,
    title: `${NAME} pixel face: printable ASCII, with its cap height, x-height, baseline and descender`,
    layers,
  });
}

// ---------------------------------------------------------------------------
// Construction: the icon at 8 px per unit inside its clear space, which is
// dotted at every unit and edged by an accent dash. Numbered badges mark the
// three anchors that must survive 32 px; the legend names them.

const CONSTRUCTION = { unit: 8, badge: 24, legendX: 448, pitch: 72 };

function badge(fill, digit, x, y) {
  const size = CONSTRUCTION.badge;
  const { width } = measure(digit, { scale: LABEL });
  return [
    { fill, d: roundedRect(box(x, y, size, size), 4), box: box(x, y, size, size) },
    lettering(palette.ink, digit, x + (size - width) / 2, y + (size - CAP) / 2),
  ];
}

/**
 * A one-pixel dashed frame along the inside of `area`. Dashes are centred on
 * every multiple of 2 * dash along each side, so each corner gets the same
 * half dash on both of its sides. Sides must be multiples of 2 * dash.
 */
function dashes(fill, area, dash) {
  const { x, y, width, height } = area;
  if (width % (2 * dash) !== 0 || height % (2 * dash) !== 0) throw new Error('guide: a dashed frame needs sides in whole dash periods');
  const half = dash / 2;
  let d = '';
  for (let p = 0; p <= width; p += 2 * dash) {
    const from = Math.max(0, p - half);
    const length = Math.min(width, p + half) - from;
    d += rect(x + from, y, length, 1) + rect(x + from, y + height - 1, length, 1);
  }
  for (let p = 0; p <= height; p += 2 * dash) {
    const from = Math.max(0, p - half);
    const length = Math.min(height, p + half) - from;
    d += rect(x, y + from, 1, length) + rect(x + width - 1, y + from, 1, length);
  }
  return { fill, d, box: area };
}

function constructionFigure(name) {
  const c = colors(name);
  const { unit, badge: badgeSize, legendX, pitch } = CONSTRUCTION;
  const g = iconGeometry();
  // The clear space, flush with the top-left corner like the other figures.
  const zone = box(0, 0, AVATAR_SIZE * unit, AVATAR_SIZE * unit);
  const iconX = zone.x + CLEAR * unit;
  const iconY = zone.y + CLEAR * unit;
  const height = zone.height;
  const layers = [];

  // The unit grid, as dots in the clear space.
  let dots = '';
  for (let j = 1; j < AVATAR_SIZE; j++) {
    for (let k = 1; k < AVATAR_SIZE; k++) {
      const inside = k >= CLEAR && k <= CLEAR + ICON_SIZE && j >= CLEAR && j <= CLEAR + ICON_SIZE;
      if (!inside) dots += rect(zone.x + k * unit, zone.y + j * unit, 1, 1);
    }
  }
  layers.push({ fill: c.dot, d: dots, box: zone });
  layers.push(dashes(c.accent, zone, 4));
  layers.push(...icon({ unit, x: iconX, y: iconY }).layers);

  // Anchor 1 sits in the corner the chamfer cuts away; 2 and 3 stand in the
  // clear space on the left, with leaders to the shutter and the label.
  const at = (u) => u * unit;
  const corner = { x: iconX + at(g.size) - badgeSize, y: iconY };
  layers.push(...badge(c.accent, '1', corner.x, corner.y));
  const leaders = [
    { digit: '2', y: iconY + at(g.shutter.y + g.shutter.height / 2), to: iconX + at(g.shutter.x) },
    { digit: '3', y: iconY + at(g.label.y + g.label.height / 2), to: iconX + at(g.label.x) },
  ];
  for (const leader of leaders) {
    const bx = zone.x + at(2);
    layers.push({ fill: c.accent, d: rect(bx + badgeSize, leader.y, leader.to - bx - badgeSize, 1), box: box(bx, leader.y, leader.to - bx, 1) });
    layers.push(...badge(c.accent, leader.digit, bx, leader.y - badgeSize / 2));
  }

  // The legend, centred on the drawing.
  const entries = [
    { mark: '1', title: 'Chamfered corner', detail: `${g.chamfer}u, top right` },
    { mark: '2', title: 'Shutter and slot', detail: `${g.shutter.width} x ${g.shutter.height}u` },
    { mark: '3', title: 'Label with one 2', detail: `${g.label.width} x ${g.label.height}u` },
    { mark: 'clear', title: 'Clear space', detail: `${CLEAR}u on every side` },
    { mark: 'grid', title: 'Unit grid', detail: `the icon is ${g.size} x ${g.size}u` },
  ];
  let y = Math.round((height - (entries.length - 1) * pitch - badgeSize) / 2);
  for (const entry of entries) {
    if (entry.mark === 'clear') {
      layers.push(dashes(c.accent, box(legendX, y, badgeSize, badgeSize), 4));
    } else if (entry.mark === 'grid') {
      let sample = '';
      for (let j = 0; j <= badgeSize / unit; j++) {
        for (let k = 0; k <= badgeSize / unit; k++) sample += rect(legendX + k * unit, y + j * unit, 1, 1);
      }
      layers.push({ fill: c.dot, d: sample, box: box(legendX, y, badgeSize + 1, badgeSize + 1) });
    } else {
      layers.push(...badge(c.accent, entry.mark, legendX, y));
    }
    const textX = legendX + badgeSize + 16;
    layers.push(lettering(c.ink, entry.title, textX, y + (badgeSize - CAP) / 2));
    layers.push(lettering(c.muted, entry.detail, textX, y + (badgeSize - CAP) / 2 + LINE));
    y += pitch;
  }

  return figure({
    height,
    title: `${NAME} icon construction: the chamfered corner, the shutter with its slot and the label with one 2, inside a clear space of ${CLEAR} units on every side`,
    layers,
  });
}

// ---------------------------------------------------------------------------
// Minimum sizes: every mark at the smallest size it is made for, drawn at that
// size and centred in a hairline cell, with its name and size beneath. The
// favicon is drawn on even units, so half a pixel per unit keeps its edges
// whole; it is the one mark shown through a nested, scaled viewport.

const SIZES = { column: 256, gap: 16, rows: [80, 64], radius: 8, captionGap: 12, rowGap: 24, bottom: 2 };

/** A one-pixel ring along the inside of `area`: the outline, and the inside cut out counter-clockwise. */
function ring(fill, area, r) {
  const { x, y, width, height } = area;
  const [ix, iy, right, bottom, ir] = [x + 1, y + 1, x + width - 1, y + height - 1, r - 1];
  const hole = `M${ix + ir} ${iy}A${ir} ${ir} 0 0 0 ${ix} ${iy + ir}V${bottom - ir}A${ir} ${ir} 0 0 0 ${ix + ir} ${bottom}`
    + `H${right - ir}A${ir} ${ir} 0 0 0 ${right} ${bottom - ir}V${iy + ir}A${ir} ${ir} 0 0 0 ${right - ir} ${iy}Z`;
  return { fill, d: roundedRect(area, r) + hole, box: area };
}

function sizesFigure(name) {
  const c = colors(name);
  const favicon = icon({ small: true });
  const faviconSize = favicon.width / 2;
  const marks = [
    [
      { name: 'favicon', width: faviconSize, height: faviconSize, nested: favicon },
      { name: 'icon', ...icon(), draw: (x, y) => icon({ x, y }) },
      { name: 'avatar', ...avatar(), draw: (x, y) => avatar({ x, y }) },
    ],
    [
      { name: 'wordmark', ...wordmark(), draw: (x, y) => wordmark({ theme: name, x, y }) },
      { name: 'logo', ...lockup(), draw: (x, y) => lockup({ theme: name, x, y }) },
      { name: 'games logo', ...gamesLockup(), draw: (x, y) => gamesLockup({ theme: name, x, y }) },
    ],
  ];
  const layers = [];
  const extra = [];
  let y = 0;
  marks.forEach((row, rowIndex) => {
    const cellHeight = SIZES.rows[rowIndex];
    row.forEach((mark, index) => {
      const cell = box(index * (SIZES.column + SIZES.gap), y, SIZES.column, cellHeight);
      const x = cell.x + (cell.width - mark.width) / 2;
      const top = cell.y + (cell.height - mark.height) / 2;
      if (!Number.isInteger(x) || !Number.isInteger(top)) throw new Error(`guide: the ${mark.name} is not centred on whole pixels`);
      layers.push(ring(c.rule, cell, SIZES.radius));
      if (mark.nested) {
        extra.push(
          `<svg x="${x}" y="${top}" width="${mark.width}" height="${mark.height}" viewBox="0 0 ${mark.nested.width} ${mark.nested.height}">`,
          mark.nested.svg,
          '</svg>',
        );
      } else {
        layers.push(...mark.draw(x, top).layers);
      }
      const size = mark.width === mark.height ? `${mark.width} px` : `${mark.width} x ${mark.height} px`;
      const captionY = cell.y + cell.height + SIZES.captionGap;
      layers.push(lettering(c.ink, mark.name, cell.x, captionY), lettering(c.muted, size, cell.x, captionY + LINE));
    });
    y += cellHeight + SIZES.captionGap + LINE + measure('X', { scale: LABEL }).height + SIZES.rowGap;
  });
  const height = y - SIZES.rowGap + SIZES.bottom;
  const listed = marks.flat().map((mark) => `${mark.name} ${mark.width === mark.height ? mark.width : `${mark.width} x ${mark.height}`} px`).join(', ');

  // The favicon's nested viewport comes after the merged paths; nothing overlaps it.
  return figure({ height, title: `${NAME} marks at their minimum sizes: ${listed}`, layers, extra });
}

export default function guide() {
  const entries = [{ path: 'brand/guide/palette.svg', svg: paletteFigure() }];
  for (const name of ['light', 'dark']) {
    entries.push(
      { path: `brand/guide/specimen-${name}.svg`, svg: specimenFigure(name) },
      { path: `brand/guide/construction-${name}.svg`, svg: constructionFigure(name) },
      { path: `brand/guide/sizes-${name}.svg`, svg: sizesFigure(name) },
    );
  }
  return entries;
}
