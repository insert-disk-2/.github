// Tests for tools/render.mjs: the library in one shared browser, the CLI in
// temporary roots. No fixture is kept in the repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decodePng, readPngInfo } from '../build.mjs';
import { Browser, RenderError, svgSize } from '../render.mjs';

const RENDER = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'render.mjs');

const svg = (body, { width = 20, height = 20, head = '<svg xmlns="http://www.w3.org/2000/svg"' } = {}) =>
  `${head} width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>Fixture</title>${body}</svg>\n`;

const SCHEME_AWARE = svg('<style>rect { fill: #ff0000 } @media (prefers-color-scheme: dark) { rect { fill: #00ff00 } }</style><rect x="5" y="5" width="10" height="10"/>');
const ANIMATED = svg('<style>rect { fill: #0000ff } @media (prefers-reduced-motion: no-preference) { rect { animation: pulse 1s infinite } } @keyframes pulse { from, to { fill: #ffff00 } }</style><rect width="20" height="20"/>');
const MALFORMED = svg('<rect width="20" height="20">');
const PAGE = (body) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title></head>
<body>${body}</body>
</html>
`;

let browser;
let work;

function pixelAt(png, x, y) {
  const { width, pixels } = decodePng(png);
  const index = (y * width + x) * 4;
  return [...pixels.subarray(index, index + 4)];
}

function makeRoot(name, files) {
  const root = path.join(work, name);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

function runRender(root, ...args) {
  return spawnSync(process.execPath, [RENDER, '--root', root, ...args], { cwd: root, encoding: 'utf8', timeout: 120000 });
}

function previewSize(root, file) {
  const info = readPngInfo(fs.readFileSync(path.join(root, 'temp', 'preview', file)));
  return [info.width, info.height];
}

before(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'id2-render-test-'));
  browser = await Browser.launch();
});

after(async () => {
  await browser?.close();
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('render.mjs library', () => {
  test('shows the light and dark state of a scheme-aware SVG', async () => {
    const light = await browser.renderSvg({ svg: SCHEME_AWARE, width: 20, height: 20, scheme: 'light' });
    const dark = await browser.renderSvg({ svg: SCHEME_AWARE, width: 20, height: 20, scheme: 'dark' });
    assert.deepEqual(pixelAt(light, 10, 10), [255, 0, 0, 255]);
    assert.deepEqual(pixelAt(dark, 10, 10), [0, 255, 0, 255]);
  });

  test('keeps a transparent background transparent and paints a given one', async () => {
    const transparent = await browser.renderSvg({ svg: SCHEME_AWARE, width: 20, height: 20 });
    const painted = await browser.renderSvg({ svg: SCHEME_AWARE, width: 20, height: 20, background: '#0d1117' });
    assert.equal(pixelAt(transparent, 1, 1)[3], 0);
    assert.deepEqual(pixelAt(painted, 1, 1), [0x0d, 0x11, 0x17, 255]);
  });

  test('renders width x height CSS pixels at the given scale', async () => {
    const png = await browser.renderSvg({ svg: SCHEME_AWARE, width: 30, height: 20, scale: 2 });
    const info = readPngInfo(png);
    assert.deepEqual([info.width, info.height], [60, 40]);
  });

  test('renders the reduced-motion resting state', async () => {
    const png = await browser.renderSvg({ svg: ANIMATED, width: 20, height: 20 });
    assert.deepEqual(pixelAt(png, 10, 10), [0, 0, 255, 255]);
  });

  test('rejects a malformed SVG with the parser message', async () => {
    await assert.rejects(
      browser.renderSvg({ svg: MALFORMED, width: 20, height: 20 }),
      (error) => error instanceof RenderError && /XML parse error: error on line 1/.test(error.message),
    );
  });

  test('svgSize reads width and height and falls back to the viewBox', () => {
    assert.deepEqual(svgSize(svg('', { width: 30, height: 12 })), { width: 30, height: 12 });
    assert.deepEqual(svgSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 32"/>'), { width: 64, height: 32 });
    assert.deepEqual(svgSize('<svg xmlns="http://www.w3.org/2000/svg" width="10px" viewBox="0 0 64 32"/>'), { width: 10, height: 5 });
    assert.equal(svgSize('<svg xmlns="http://www.w3.org/2000/svg"/>'), null);
  });
});

describe('render.mjs CLI', () => {
  test('writes SVG previews, page captures and contact sheets, and clears directory outputs', () => {
    const root = makeRoot('complete', {
      'brand/icon.svg': svg('<rect width="16" height="16" fill="#1e5aa8"/>', { width: 16, height: 16 }),
      'brand/guide/wide.svg': svg('<rect width="40" height="10" fill="#ff8800"/>', { width: 40, height: 10 }),
      'docs/index.html': PAGE('<h1>Fixture</h1><img src="assets/logo.svg" alt="Logo" width="80" height="20">'),
      'docs/assets/logo.svg': svg('<rect width="40" height="10"/>', { width: 40, height: 10 }),
      'temp/preview/brand/stale.png': 'stale',
    });
    const result = runRender(root);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(previewSize(root, 'brand/icon.light.png'), [32, 32]);
    assert.deepEqual(previewSize(root, 'brand/icon.dark.png'), [32, 32]);
    assert.deepEqual(previewSize(root, 'brand/guide/wide.light.png'), [80, 20]);
    assert.deepEqual(pixelAt(fs.readFileSync(path.join(root, 'temp/preview/brand/guide/wide.dark.png')), 0, 0), [0xff, 0x88, 0x00, 255]);
    assert.equal(previewSize(root, 'docs/index.1440.light.png')[0], 1440);
    assert.equal(previewSize(root, 'docs/index.390.dark.png')[0], 390);
    for (const file of ['brand/_sheet.light.png', 'brand/_sheet.dark.png', 'docs/_sheet.light.png', 'docs/_sheet.dark.png']) {
      assert.ok(fs.existsSync(path.join(root, 'temp/preview', file)), file);
    }
    assert.equal(fs.existsSync(path.join(root, 'temp/preview/brand/stale.png')), false);
  });

  test('a file argument only overwrites its own outputs', () => {
    const root = makeRoot('single', {
      'brand/icon.svg': svg('<rect width="16" height="16"/>', { width: 16, height: 16 }),
      'temp/preview/brand/other.png': 'kept',
    });
    const result = runRender(root, 'brand/icon.svg');
    assert.equal(result.status, 0, result.stderr);
    assert.ok(fs.existsSync(path.join(root, 'temp/preview/brand/icon.light.png')));
    assert.equal(fs.readFileSync(path.join(root, 'temp/preview/brand/other.png'), 'utf8'), 'kept');
  });

  test('fails on a malformed SVG with the parser message', () => {
    const root = makeRoot('malformed', { 'brand/broken.svg': MALFORMED });
    const result = runRender(root, 'brand');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^brand\/broken\.svg: XML parse error: error on line 1 at column \d+/m);
  });

  test('fails on a page with a missing image', () => {
    const root = makeRoot('missing-image', { 'docs/index.html': PAGE('<img src="assets/missing.png" alt="Missing">') });
    const result = runRender(root, 'docs');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^docs\/index\.html: failed to load docs\/assets\/missing\.png: net::ERR_FILE_NOT_FOUND/m);
  });

  test('fails on a page that makes an http request', () => {
    const root = makeRoot('http-request', { 'docs/index.html': PAGE('<img src="http://id2-render-test.invalid/logo.png" alt="Remote">') });
    const result = runRender(root, 'docs');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^docs\/index\.html: request that does not stay local: http:\/\/id2-render-test\.invalid\/logo\.png/m);
  });
});
