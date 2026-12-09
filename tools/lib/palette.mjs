/**
 * The brand palette: the Amiga Workbench 1.3 set (#0055AA blue, #FFFFFF white,
 * #000022 near-black, #FF8800 orange), modernised. Compositions take their
 * colours from here by role instead of writing hex codes of their own.
 *
 * palette (also the default export), frozen, lower-case "#rrggbb" values:
 *   disk        the disk body. One colour for both themes: at least 3:1 against
 *               bgLight and bgDark, so the square icon is one file on both.
 *   shutter     the metal shutter
 *   slot        the window in the shutter
 *   label       the paper label on the disk
 *   ink         lettering on light grounds, and the "2" on the label: at least
 *               7:1 against label, paper and bgLight
 *   inkMuted    secondary lettering on light grounds: at least 7:1 on bgLight
 *   paper       lettering on dark grounds: at least 7:1 against ink, screen and
 *               bgDark
 *   paperMuted  secondary lettering on dark grounds: at least 7:1 on bgDark
 *   accent      the prompt cursor and small highlights: at least 3:1 against
 *               bgLight, bgDark and screen
 *   screen      a deep navy ground: the avatar tile and boot-screen panels. The
 *               disk keeps 3:1 against it.
 *   bgLight     GitHub's light background, #ffffff
 *   bgDark      GitHub's dark background, #0d1117
 *
 * theme(name) -> { ink, muted, background, accent }
 *   Lettering, secondary lettering, ground and accent for 'light' (marks on
 *   light backgrounds) or 'dark' (marks on dark backgrounds). Throws on other
 *   names.
 *
 * luminance(hex) -> number          WCAG relative luminance of "#rrggbb"
 * contrast(a, b) -> number          WCAG contrast ratio of two colours, 1 to 21
 */

export const palette = Object.freeze({
  disk: '#2a6dd0',
  shutter: '#d3dae3',
  slot: '#0b1020',
  label: '#ffffff',
  ink: '#0b1020',
  inkMuted: '#4b5567',
  paper: '#ffffff',
  paperMuted: '#a3adbd',
  accent: '#e06c00',
  screen: '#14223f',
  bgLight: '#ffffff',
  bgDark: '#0d1117',
});

export default palette;

const THEMES = Object.freeze({
  light: Object.freeze({ ink: palette.ink, muted: palette.inkMuted, background: palette.bgLight, accent: palette.accent }),
  dark: Object.freeze({ ink: palette.paper, muted: palette.paperMuted, background: palette.bgDark, accent: palette.accent }),
});

export function theme(name) {
  const found = THEMES[name];
  if (!found) throw new RangeError(`palette: theme must be "light" or "dark", got ${name}`);
  return found;
}

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new TypeError(`palette: expected "#rrggbb", got ${hex}`);
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 0xff) + 0.0722 * channel(n & 0xff);
}

export function contrast(a, b) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}
