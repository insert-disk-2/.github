#!/usr/bin/env node
/**
 * Runs composition modules and writes the files they describe: SVG text and PNG
 * renders of those SVGs. The SVGs are the source; PNGs exist only for places that
 * refuse SVG. Generated files are not edited by hand.
 *
 * CLI
 *   node tools/build.mjs [name ...]
 *     Runs tools/compositions/<name>.mjs, or every module there sorted by name if
 *     no name is given. It first writes every SVG output (UTF-8, LF, trailing
 *     newline), then renders every PNG output in one browser session. Files whose
 *     content is already current are left alone, and nothing but the outputs of
 *     the named modules is touched.
 *   node tools/build.mjs --check [name ...]
 *     Writes nothing. Exits 1 if a generated SVG differs from its file (line
 *     endings ignored), or if a PNG is missing, has other dimensions, or differs
 *     in pixels from a fresh render. The tolerance: at most 0.01% of the pixels
 *     may differ by more than 16 (of 255) in an alpha-premultiplied channel.
 *   Options, mainly for tests:
 *     --compositions <dir>  where the modules are (default tools/compositions)
 *     --root <dir>          the output root that entry paths are relative to
 *                           (default: the repository that contains this script)
 *
 * Composition module
 *   Default-exports an array, or a possibly async function returning one, of:
 *     { path: 'brand/icon.svg', svg: '<svg ...>...</svg>' }
 *     { path: 'brand/png/icon-1024.png',
 *       render: { from: 'brand/icon.svg', width: 1024, height: 1024,
 *                 background: '#rrggbb', scheme: 'light' } }
 *   Paths are relative to the root and use `/`. `width` and `height` are the PNG's
 *   pixel size; the SVG is shown as an <img> of that CSS size at device scale 1.
 *   `background` is optional (transparent without it), `scheme` is optional
 *   ('light' or 'dark', default 'light'). `from` may name an SVG that another
 *   module generates or a file that exists. The same path from two modules is an
 *   error.
 *
 * Library (used by the tests)
 *   build({ names, check, compositionsDir, root, log }) -> Promise<{ written, problems }>
 *   readPngInfo(buffer) -> { width, height, bitDepth, colorType, interlace }
 *   decodePng(buffer) -> { width, height, pixels }   pixels: RGBA, 8 bit
 *     Decodes non-interlaced 8-bit RGB and RGBA PNGs, which is what Chrome writes.
 *   comparePixels(a, b) -> { equal, differing, total, maxDelta }
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { Browser, RenderError, REPO_ROOT } from './render.mjs';

export const COMPOSITIONS_DIR = path.join(REPO_ROOT, 'tools', 'compositions');
export const PIXEL_TOLERANCE = { delta: 16, ratio: 0.0001 };
const MAX_PNG_SIZE = 16384;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// ---------------------------------------------------------------------------
// PNG

export function readPngInfo(buffer) {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('not a PNG file');
  if (buffer.toString('latin1', 12, 16) !== 'IHDR') throw new Error('PNG file without IHDR chunk');
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
    interlace: buffer[28],
  };
}

function paeth(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}

export function decodePng(buffer) {
  const info = readPngInfo(buffer);
  if (info.bitDepth !== 8 || (info.colorType !== 2 && info.colorType !== 6)) {
    throw new Error(`unsupported PNG format (bit depth ${info.bitDepth}, colour type ${info.colorType}); expected 8-bit RGB or RGBA`);
  }
  if (info.interlace !== 0) throw new Error('interlaced PNG files are not supported');
  const data = [];
  for (let offset = 8; offset + 8 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    if (type === 'IDAT') data.push(buffer.subarray(offset + 8, offset + 8 + length));
    if (type === 'IEND') break;
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(data));
  const { width, height } = info;
  const channels = info.colorType === 6 ? 4 : 3;
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('PNG image data is truncated');
  const pixels = new Uint8Array(width * height * 4);
  let previous = new Uint8Array(stride);
  let current = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1) + 1;
    const filter = raw[start - 1];
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? current[x - channels] : 0;
      const up = previous[x];
      let predictor;
      if (filter === 0) predictor = 0;
      else if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) predictor = paeth(left, up, x >= channels ? previous[x - channels] : 0);
      else throw new Error(`invalid PNG filter type ${filter} in row ${y}`);
      current[x] = (raw[start + x] + predictor) & 0xff;
    }
    for (let x = 0, target = y * width * 4; x < width; x++, target += 4) {
      const source = x * channels;
      pixels[target] = current[source];
      pixels[target + 1] = current[source + 1];
      pixels[target + 2] = current[source + 2];
      pixels[target + 3] = channels === 4 ? current[source + 3] : 255;
    }
    [previous, current] = [current, previous];
  }
  return { width, height, pixels };
}

export function comparePixels(a, b, { delta = PIXEL_TOLERANCE.delta, ratio = PIXEL_TOLERANCE.ratio } = {}) {
  const total = a.width * a.height;
  if (a.width !== b.width || a.height !== b.height) return { equal: false, differing: total, total, maxDelta: 255 };
  const pa = a.pixels;
  const pb = b.pixels;
  let differing = 0;
  let maxDelta = 0;
  for (let i = 0; i < pa.length; i += 4) {
    const alphaA = pa[i + 3];
    const alphaB = pb[i + 3];
    let distance = Math.abs(alphaA - alphaB);
    for (let c = 0; c < 3; c++) {
      const channel = Math.abs(pa[i + c] * alphaA - pb[i + c] * alphaB) / 255;
      if (channel > distance) distance = channel;
    }
    if (distance > maxDelta) maxDelta = distance;
    if (distance > delta) differing++;
  }
  return { equal: differing <= Math.floor(total * ratio), differing, total, maxDelta: Math.round(maxDelta) };
}

// ---------------------------------------------------------------------------
// Compositions

function pathProblem(value) {
  if (typeof value !== 'string' || value === '') return 'must be a non-empty string';
  if (/[\\:*?"<>|\u0000-\u001f]/.test(value)) return 'must be relative, use "/" and avoid \\ : * ? " < > |';
  const segments = value.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return 'must be relative to the root, without empty, "." or ".." segments';
  }
  if (segments[0] === '.git') return 'must not point into .git';
  return null;
}

function describe(value) {
  return typeof value === 'string' ? JSON.stringify(value) : String(value);
}

function validateEntry(entry, where) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return [`${where}: an entry must be an object`];
  const errors = [];
  const at = typeof entry.path === 'string' ? `${where} ${entry.path}` : where;
  const pathError = pathProblem(entry.path);
  if (pathError) errors.push(`${at}: path ${pathError}`);
  for (const key of Object.keys(entry)) {
    if (!['path', 'svg', 'render'].includes(key)) errors.push(`${at}: unknown key "${key}"`);
  }
  if (('svg' in entry) === ('render' in entry)) {
    errors.push(`${at}: give exactly one of "svg" and "render"`);
    return errors;
  }
  if ('svg' in entry) {
    if (typeof entry.svg !== 'string' || !entry.svg.includes('<svg')) errors.push(`${at}: "svg" must be SVG markup`);
    if (!pathError && !entry.path.endsWith('.svg')) errors.push(`${at}: an "svg" entry needs a path ending in .svg`);
    return errors;
  }
  const { render } = entry;
  if (render === null || typeof render !== 'object' || Array.isArray(render)) return [...errors, `${at}: "render" must be an object`];
  if (!pathError && !entry.path.endsWith('.png')) errors.push(`${at}: a "render" entry needs a path ending in .png`);
  for (const key of Object.keys(render)) {
    if (!['from', 'width', 'height', 'background', 'scheme'].includes(key)) errors.push(`${at}: unknown render key "${key}"`);
  }
  const fromError = pathProblem(render.from);
  if (fromError) errors.push(`${at}: render.from ${fromError}`);
  else if (!render.from.endsWith('.svg')) errors.push(`${at}: render.from must name an .svg file`);
  for (const key of ['width', 'height']) {
    const value = render[key];
    if (!Number.isInteger(value) || value < 1 || value > MAX_PNG_SIZE) {
      errors.push(`${at}: render.${key} must be an integer from 1 to ${MAX_PNG_SIZE}, got ${describe(value)}`);
    }
  }
  if (render.background !== undefined && !/^#[0-9a-fA-F]{6}$/.test(render.background)) {
    errors.push(`${at}: render.background must be "#rrggbb", got ${describe(render.background)}`);
  }
  if (render.scheme !== undefined && render.scheme !== 'light' && render.scheme !== 'dark') {
    errors.push(`${at}: render.scheme must be "light" or "dark", got ${describe(render.scheme)}`);
  }
  return errors;
}

export async function loadCompositions({ names = [], compositionsDir = COMPOSITIONS_DIR } = {}) {
  let modules;
  if (names.length === 0) {
    const files = fs.existsSync(compositionsDir) ? fs.readdirSync(compositionsDir) : [];
    modules = files.filter((file) => file.endsWith('.mjs')).sort().map((file) => file.slice(0, -'.mjs'.length));
  } else {
    modules = [...new Set(names.map((name) => name.replace(/\.mjs$/, '')))];
    for (const name of modules) {
      if (!/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(name)) throw new Error(`invalid composition name "${name}"`);
      if (!fs.existsSync(path.join(compositionsDir, `${name}.mjs`))) {
        throw new Error(`unknown composition "${name}": ${path.join(compositionsDir, `${name}.mjs`)} does not exist`);
      }
    }
  }
  const loaded = [];
  for (const name of modules) {
    const file = path.join(compositionsDir, `${name}.mjs`);
    let exported;
    try {
      exported = (await import(pathToFileURL(file).href)).default;
    } catch (error) {
      throw new Error(`${name}: cannot load ${file}: ${error instanceof Error ? error.stack : error}`);
    }
    const entries = typeof exported === 'function' ? await exported() : exported;
    if (!Array.isArray(entries)) throw new Error(`${name}: the default export must be an array of entries or a function that returns one`);
    loaded.push({ name, entries });
  }
  return loaded;
}

function collectEntries(modules) {
  const errors = [];
  const owners = new Map();
  const svgs = [];
  const renders = [];
  for (const { name, entries } of modules) {
    entries.forEach((entry, index) => {
      const entryErrors = validateEntry(entry, `${name}[${index}]`);
      if (entryErrors.length > 0) {
        errors.push(...entryErrors);
        return;
      }
      if (owners.has(entry.path)) {
        const other = owners.get(entry.path);
        errors.push(other === name ? `${entry.path}: listed twice by ${name}` : `${entry.path}: written by both ${other} and ${name}`);
        return;
      }
      owners.set(entry.path, name);
      if ('svg' in entry) svgs.push({ module: name, path: entry.path, svg: entry.svg });
      else renders.push({ module: name, path: entry.path, render: entry.render });
    });
  }
  return { errors, svgs, renders };
}

function normaliseSvg(text) {
  const lf = text.replace(/\r\n?/g, '\n');
  return lf.endsWith('\n') ? lf : `${lf}\n`;
}

function readIfExists(file, encoding) {
  try {
    return fs.readFileSync(file, encoding);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Build and check

export async function build({ names = [], check = false, compositionsDir = COMPOSITIONS_DIR, root = REPO_ROOT, log = console.log } = {}) {
  root = path.resolve(root);
  const modules = await loadCompositions({ names, compositionsDir });
  const { errors, svgs, renders } = collectEntries(modules);
  if (errors.length > 0) return { written: [], problems: errors };

  const written = [];
  const problems = [];
  const hint = (module) => `; run node tools/build.mjs ${module}`;
  const target = (relative) => path.join(root, ...relative.split('/'));
  const generated = new Map();

  for (const entry of svgs) {
    const text = normaliseSvg(entry.svg);
    generated.set(entry.path, text);
    const file = target(entry.path);
    const current = readIfExists(file, 'utf8');
    if (check) {
      if (current === null) problems.push(`${entry.path}: missing${hint(entry.module)}`);
      else if (current.replace(/\r\n?/g, '\n') !== text) problems.push(`${entry.path}: differs from the generated output${hint(entry.module)}`);
    } else if (current !== text) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, 'utf8');
      written.push(entry.path);
      log(`wrote ${entry.path}`);
    }
  }

  const pending = [];
  for (const entry of renders) {
    const { from, width, height } = entry.render;
    if (!generated.has(from) && !fs.existsSync(target(from))) {
      problems.push(`${entry.path}: render.from ${from} does not exist and is not generated by the modules run`);
      continue;
    }
    if (check) {
      const current = readIfExists(target(entry.path));
      if (current === null) {
        problems.push(`${entry.path}: missing${hint(entry.module)}`);
        continue;
      }
      let info;
      try {
        info = readPngInfo(current);
      } catch (error) {
        problems.push(`${entry.path}: cannot read: ${error.message}${hint(entry.module)}`);
        continue;
      }
      if (info.width !== width || info.height !== height) {
        problems.push(`${entry.path}: is ${info.width}x${info.height}, expected ${width}x${height}${hint(entry.module)}`);
        continue;
      }
      pending.push({ ...entry, current });
    } else {
      pending.push(entry);
    }
  }

  if (pending.length > 0) {
    const browser = await Browser.launch();
    try {
      for (const entry of pending) {
        const { from, width, height, background, scheme = 'light' } = entry.render;
        const input = check && generated.has(from) ? { svg: generated.get(from) } : { file: target(from) };
        let png;
        try {
          png = await browser.renderSvg({ ...input, width, height, scale: 1, background, scheme });
        } catch (error) {
          if (!(error instanceof RenderError)) throw error;
          problems.push(`${entry.path}: cannot render ${from}: ${error.message}`);
          continue;
        }
        if (check) {
          let result;
          try {
            result = comparePixels(decodePng(entry.current), decodePng(png));
          } catch (error) {
            problems.push(`${entry.path}: cannot compare: ${error.message}${hint(entry.module)}`);
            continue;
          }
          if (!result.equal) {
            problems.push(`${entry.path}: differs from a fresh render in ${result.differing} of ${result.total} pixels (largest difference ${result.maxDelta})${hint(entry.module)}`);
          }
        } else {
          const file = target(entry.path);
          const current = readIfExists(file);
          if (current === null || !current.equals(png)) {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, png);
            written.push(entry.path);
            log(`wrote ${entry.path}`);
          }
        }
      }
    } finally {
      await browser.close();
    }
  }

  const total = svgs.length + renders.length;
  if (check) {
    log(problems.length === 0 ? `${total} generated ${total === 1 ? 'file is' : 'files are'} up to date` : `${problems.length} of ${total} generated files are not up to date`);
  } else {
    log(`${written.length} written, ${total - written.length - problems.length} unchanged${problems.length > 0 ? `, ${problems.length} failed` : ''}`);
  }
  return { written, problems };
}

const USAGE = `Usage: node tools/build.mjs [--check] [--compositions <dir>] [--root <dir>] [name ...]

Runs tools/compositions/<name>.mjs (default: all) and writes their SVG and PNG
outputs. With --check it writes nothing and exits 1 if any output is stale.`;

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      check: { type: 'boolean' },
      compositions: { type: 'string' },
      root: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  process.once('SIGINT', () => process.exit(130));
  const { problems } = await build({
    names: positionals,
    check: Boolean(values.check),
    compositionsDir: values.compositions ? path.resolve(values.compositions) : COMPOSITIONS_DIR,
    root: values.root ? path.resolve(values.root) : REPO_ROOT,
  });
  for (const problem of problems) console.error(problem);
  return problems.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  main().then(
    (code) => { process.exitCode = code; },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    },
  );
}
