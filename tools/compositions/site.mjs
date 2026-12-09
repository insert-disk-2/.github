// The generated assets of the GitHub Pages site in docs/assets/: the favicon
// with its 32 px PNG fallback, the 180 px apple-touch-icon, the hero logo and
// the 1280 x 640 social card (og:image, and later the repository's social
// preview). Every mark comes from tools/lib/marks.mjs and every edge lands on a
// whole pixel at the size the file is made for.
//
// docs/index.html and docs/404.html are written by hand. index.html refers to
// these files relatively. 404.html is served at any path, so it inlines its
// marks instead: notFoundIcon() and notFoundFavicon() below give the exact
// markup, and tools/test/site.test.mjs fails when 404.html no longer matches it.

import { gamesLockup, icon, merge } from '../lib/marks.mjs';
import { palette } from '../lib/palette.mjs';
import { layout, measure } from '../lib/pixelfont.mjs';
import { svgDocument } from '../lib/svg.mjs';

const STUDIO = 'Insert Disk 2 Games';
const TAGLINE = ['Too many game ideas,', 'never enough free cycles.'];

// The card is set at 4 px per unit: the lockup's wordmark at 8 px per font
// pixel, "G A M E S" and the two tagline lines at 4.
const CARD = { width: 1280, height: 640, unit: 4, gap: 72, lineGap: 16 };

// The icon at 4 px per unit (128 px) centred on the avatar's screen tile, which
// leaves room for the rounded mask iOS puts on home screen icons.
const TOUCH = { size: 180, unit: 4 };

// The hero shows the logo at up to 4 px per unit. Its cursor blinks four times once
// the boot lines of the page have been typed (about 2.4 s), then rests visible:
// blinking stops well within five seconds, and reduced motion keeps it still.
const HERO_SCALE = 4;
const HERO_STYLE = [
  '<style>',
  '@keyframes blink { 50% { opacity: 0; } }',
  '@media (prefers-reduced-motion: no-preference) {',
  '  .cursor { animation: blink 1.06s step-end 2.4s 4; }',
  '}',
  '</style>',
];

function rectLayer(fill, x, y, width, height) {
  return { fill, d: `M${x} ${y}H${x + width}V${y + height}H${x}Z`, box: { x, y, width, height } };
}

function socialCard() {
  const { width, height, unit, gap, lineGap } = CARD;
  const lines = TAGLINE.map((text) => ({ text, ...measure(text, { scale: unit }) }));
  const blockHeight = gamesLockup({ unit }).height + gap + lines.reduce((sum, line) => sum + line.height, 0) + lineGap * (lines.length - 1);
  const top = Math.round((height - blockHeight) / 2);
  const lockup = gamesLockup({ unit, theme: 'dark', x: Math.round((width - gamesLockup({ unit }).width) / 2), y: top });
  const layers = [rectLayer(palette.screen, 0, 0, width, height), ...lockup.layers];
  let y = top + lockup.height + gap;
  for (const line of lines) {
    const x = Math.round((width - line.width) / 2);
    const text = layout(line.text, { scale: unit, x, y });
    layers.push({ fill: palette.paperMuted, d: text.d, box: { x, y, width: text.width, height: text.height } });
    y += line.height + lineGap;
  }
  return svgDocument({ width, height, title: `${STUDIO}: ${TAGLINE.join(' ')}`, body: merge(layers) });
}

function touchIcon() {
  const { size, unit } = TOUCH;
  const inset = (size - icon({ unit }).width) / 2;
  const layers = [rectLayer(palette.screen, 0, 0, size, size), ...icon({ unit, x: inset, y: inset }).layers];
  return svgDocument({ width: size, height: size, title: `${STUDIO} icon`, body: merge(layers) });
}

function heroLogo() {
  const mark = gamesLockup({ theme: 'dark' });
  return svgDocument({
    width: mark.width * HERO_SCALE,
    height: mark.height * HERO_SCALE,
    viewBox: [0, 0, mark.width, mark.height],
    title: `${STUDIO} logo`,
    body: [...HERO_STYLE, mark.svg],
  });
}

function favicon() {
  const mark = icon({ small: true });
  return svgDocument({ width: mark.width, height: mark.height, title: 'Insert Disk 2 favicon', body: mark.svg });
}

/** The <svg> element docs/404.html inlines: the full icon, drawn 3 px per unit. */
export function notFoundIcon() {
  const mark = icon();
  return [
    `<svg class="disk" xmlns="http://www.w3.org/2000/svg" width="${mark.width * 3}" height="${mark.height * 3}" viewBox="0 0 ${mark.width} ${mark.height}" role="img" aria-labelledby="disk-title">`,
    '<title id="disk-title">Insert Disk 2 logo</title>',
    mark.svg,
    '</svg>',
  ].join('\n');
}

/** The data: URL docs/404.html uses as its icon: the favicon, which needs no request. */
export function notFoundFavicon() {
  const mark = icon({ small: true });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${mark.width} ${mark.height}">${mark.svg.replace(/\n/g, '')}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export default function site() {
  return [
    { path: 'docs/assets/favicon.svg', svg: favicon() },
    { path: 'docs/assets/favicon-32.png', render: { from: 'docs/assets/favicon.svg', width: 32, height: 32 } },
    { path: 'docs/assets/apple-touch-icon.svg', svg: touchIcon() },
    { path: 'docs/assets/apple-touch-icon.png', render: { from: 'docs/assets/apple-touch-icon.svg', width: TOUCH.size, height: TOUCH.size, background: palette.screen } },
    { path: 'docs/assets/logo-games-dark.svg', svg: heroLogo() },
    { path: 'docs/assets/social-card.svg', svg: socialCard() },
    { path: 'docs/assets/social-card.png', render: { from: 'docs/assets/social-card.svg', width: CARD.width, height: CARD.height, background: palette.screen } },
  ];
}
