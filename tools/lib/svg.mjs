/**
 * Helpers for writing SVG documents in composition modules.
 *
 * svgDocument({ width, height, title, body, viewBox, attributes }) -> string
 *   A complete SVG document. The root always carries xmlns, width, height and
 *   viewBox (default `0 0 width height`; pass a string or an array of four
 *   numbers to change it), then any extra `attributes` (an object, written with
 *   attrs()). The first child is <title> with the escaped `title`, which must be
 *   non-empty. `body` is markup: a string or an array of strings, joined by
 *   newlines and indented by two spaces. The result ends with a newline.
 *   Throws on a missing title, a size that is not positive, or an attempt to
 *   override xmlns, width, height or viewBox through `attributes`.
 *
 * num(value, digits = 3) -> string
 *   Compact number formatting without float noise: rounds to `digits` decimals
 *   and drops trailing zeros, so 0.1 + 0.2 -> "0.3", 2.50 -> "2.5", 4 -> "4".
 *   Never returns "-0" or an exponent. Throws on NaN and infinities.
 *
 * attrs(object) -> string
 *   ` name="value"` pairs in insertion order, for building tags. Numbers go
 *   through num(), other values are converted to strings and XML-escaped.
 *   Entries whose value is null, undefined or false are left out.
 *
 * escapeXml(text) -> string
 *   Escapes &, <, >, " and ' for text and attribute values.
 *
 * SVG_NS
 *   The SVG namespace URI.
 *
 * The checker (tools/check.mjs) enforces the rules these helpers are made for:
 * no <text>, no fonts, no external references, no scripts.
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';

const RESERVED_ROOT_ATTRIBUTES = new Set(['xmlns', 'width', 'height', 'viewBox']);

export function num(value, digits = 3) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`num: expected a finite number, got ${String(value)}`);
  }
  let text = value.toFixed(digits);
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return text === '-0' ? '0' : text;
}

export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function attrs(object) {
  let out = '';
  for (const [name, value] of Object.entries(object)) {
    if (value === null || value === undefined || value === false) continue;
    const text = typeof value === 'number' ? num(value) : escapeXml(value);
    out += ` ${name}="${text}"`;
  }
  return out;
}

export function svgDocument({ width, height, title, body = '', viewBox, attributes = {} }) {
  if (!(typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0)) {
    throw new RangeError(`svgDocument: width and height must be positive numbers, got ${width} x ${height}`);
  }
  if (typeof title !== 'string' || title.trim() === '') {
    throw new TypeError('svgDocument: a non-empty title is required');
  }
  for (const name of Object.keys(attributes)) {
    if (RESERVED_ROOT_ATTRIBUTES.has(name)) {
      throw new TypeError(`svgDocument: "${name}" is set by svgDocument itself`);
    }
  }
  const box = viewBox ?? [0, 0, width, height];
  const boxText = Array.isArray(box) ? box.map((n) => num(n)).join(' ') : String(box);
  const lines = (Array.isArray(body) ? body.join('\n') : String(body)).replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  const markup = lines.map((line) => (line.trim() === '' ? '' : `  ${line}`));
  const root = attrs({ xmlns: SVG_NS, width, height, viewBox: boxText, ...attributes });
  return [`<svg${root}>`, `  <title>${escapeXml(title)}</title>`, ...markup, '</svg>', ''].join('\n');
}
