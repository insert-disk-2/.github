// The org landing page: the banner at the top of profile/README.md, one file per
// GitHub theme. The games lockup from tools/lib/marks.mjs sits centred on a wide
// rounded panel. The banner is 840 x 240 user units, one unit per CSS pixel at
// its own size, and the lockup is drawn at unit 3, so every edge lies on whole
// units; README.md scales the banner to the width of its column.
//
// - banner-dark.svg, the boot screen: the lockup in paper lettering on the navy
//   screen panel.
// - banner-light.svg, a white card for light pages: the lockup in ink lettering,
//   framed by a one-unit hairline in the shutter's light metal grey, as fine as
//   GitHub's own borders.
//
// Both panels are opaque, so each banner stays legible on either page colour.
// The cursor blinks only for visitors without a reduced-motion preference;
// static renders and everyone else see it lit.

import { gamesLockup, merge } from '../lib/marks.mjs';
import { palette } from '../lib/palette.mjs';
import { num, svgDocument } from '../lib/svg.mjs';

const LOCKUP_UNIT = 3;
const WIDTH = 280 * LOCKUP_UNIT;
const HEIGHT = 80 * LOCKUP_UNIT;
const RADIUS = 4 * LOCKUP_UNIT;
const HAIRLINE = 1;
const TITLE = 'Insert Disk 2 Games banner';

// The cursor is lit for half of a 1.06 s cycle, a classic caret rhythm.
const BLINK = `<style>
@media (prefers-reduced-motion: no-preference) {
  .cursor { animation: blink 1.06s step-end infinite; }
  @keyframes blink { 50% { opacity: 0; } }
}
</style>`;

/** A clockwise rectangle with every corner rounded to radius r. */
function roundedRect({ x, y, width, height }, r) {
  const right = x + width;
  const bottom = y + height;
  return `M${num(x + r)} ${num(y)}H${num(right - r)}A${num(r)} ${num(r)} 0 0 1 ${num(right)} ${num(y + r)}`
    + `V${num(bottom - r)}A${num(r)} ${num(r)} 0 0 1 ${num(right - r)} ${num(bottom)}`
    + `H${num(x + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x)} ${num(bottom - r)}`
    + `V${num(y + r)}A${num(r)} ${num(r)} 0 0 1 ${num(x + r)} ${num(y)}Z`;
}

/** The banner's panel, or the part of it inside an inset border. */
function panel(fill, inset = 0) {
  const box = { x: inset, y: inset, width: WIDTH - 2 * inset, height: HEIGHT - 2 * inset };
  return { fill, d: roundedRect(box, RADIUS - inset), box };
}

function banner(theme) {
  // Centred, with the position snapped to whole units.
  const size = gamesLockup({ unit: LOCKUP_UNIT });
  const mark = gamesLockup({
    unit: LOCKUP_UNIT,
    theme,
    x: Math.round((WIDTH - size.width) / 2),
    y: Math.round((HEIGHT - size.height) / 2),
  });
  const ground = theme === 'dark'
    ? [panel(palette.screen)]
    : [panel(palette.shutter), panel(palette.bgLight, HAIRLINE)];
  return svgDocument({
    width: WIDTH,
    height: HEIGHT,
    title: TITLE,
    body: [BLINK, merge([...ground, ...mark.layers])],
  });
}

export default function profile() {
  return ['light', 'dark'].map((theme) => ({ path: `profile/assets/banner-${theme}.svg`, svg: banner(theme) }));
}
