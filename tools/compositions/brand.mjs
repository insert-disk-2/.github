// The brand core: icon, favicon, avatar, wordmark and lockups as SVG, and the
// 1024 px PNG exports of the icon (transparent) and the avatar (opaque). Every
// mark comes from tools/lib/marks.mjs, drawn at unit 1 and shown at a whole
// number of CSS pixels per unit, so each file is pixel-exact at its own size.

import { avatar, gamesLockup, icon, lockup, wordmark } from '../lib/marks.mjs';
import { palette } from '../lib/palette.mjs';
import { svgDocument } from '../lib/svg.mjs';

const NAME = 'Insert Disk 2';

function document(mark, title, pixelsPerUnit) {
  return svgDocument({
    width: mark.width * pixelsPerUnit,
    height: mark.height * pixelsPerUnit,
    viewBox: [0, 0, mark.width, mark.height],
    title,
    body: mark.svg,
  });
}

export default function brand() {
  const entries = [
    { path: 'brand/icon.svg', svg: document(icon(), `${NAME} icon`, 8) },
    { path: 'brand/favicon.svg', svg: document(icon({ small: true }), `${NAME} favicon`, 1) },
    { path: 'brand/avatar.svg', svg: document(avatar(), `${NAME} avatar`, 8) },
  ];
  for (const theme of ['light', 'dark']) {
    entries.push(
      { path: `brand/wordmark-${theme}.svg`, svg: document(wordmark({ theme }), `${NAME} wordmark`, 2) },
      { path: `brand/logo-${theme}.svg`, svg: document(lockup({ theme }), `${NAME} logo`, 2) },
      { path: `brand/logo-games-${theme}.svg`, svg: document(gamesLockup({ theme }), `${NAME} Games logo`, 2) },
    );
  }
  entries.push(
    { path: 'brand/png/icon-1024.png', render: { from: 'brand/icon.svg', width: 1024, height: 1024 } },
    { path: 'brand/png/avatar-1024.png', render: { from: 'brand/avatar.svg', width: 1024, height: 1024, background: palette.screen } },
  );
  return entries;
}
