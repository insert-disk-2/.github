// Tests for tools/build.mjs and tools/lib/svg.mjs. Fixture compositions and
// outputs live in a temporary directory, never in the repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodePng, readPngInfo } from '../build.mjs';
import { attrs, num, svgDocument } from '../lib/svg.mjs';

const TOOLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = path.join(TOOLS, 'build.mjs');
const SVG_LIB = pathToFileURL(path.join(TOOLS, 'lib', 'svg.mjs')).href;

const SHAPE = { width: 32, height: 32, title: 'Shape', body: '<path fill="#1e5aa8" d="M8 8h16v16H8z"/>' };
const MARK = { width: 8, height: 8, title: 'Mark', body: '<path d="M0 0h8v8H0z"/>' };

// Returns the SVG with CRLF line endings and no trailing newline, so the test
// sees the runner normalise it.
const SHAPES_MODULE = `import { svgDocument } from ${JSON.stringify(SVG_LIB)};
export default async () => [
  { path: 'art/shape.svg', svg: svgDocument(${JSON.stringify(SHAPE)}).trimEnd().replace(/\\n/g, '\\r\\n') },
  { path: 'art/png/shape-64.png', render: { from: 'art/shape.svg', width: 64, height: 64 } },
  { path: 'art/png/shape-tile-48.png', render: { from: 'art/shape.svg', width: 48, height: 48, background: '#ffffff', scheme: 'dark' } },
];
`;
const MARK_MODULE = `import { svgDocument } from ${JSON.stringify(SVG_LIB)};
export default [{ path: 'other/mark.svg', svg: svgDocument(${JSON.stringify(MARK)}) }];
`;
const DUPLICATE_MODULE = `export default [{ path: 'dup/same.svg', svg: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1" viewBox="0 0 1 1"><title>Same</title></svg>' }];
`;

let work;
let compositions;
let fresh;

function runBuild(...args) {
  return spawnSync(process.execPath, [BUILD, ...args], { encoding: 'utf8', timeout: 120000 });
}

function copyOutputs(name) {
  const target = path.join(work, name);
  fs.cpSync(fresh, target, { recursive: true });
  return target;
}

function pixelAt(png, x, y) {
  const { width, pixels } = decodePng(png);
  const index = (y * width + x) * 4;
  return [...pixels.subarray(index, index + 4)];
}

function encodePng({ width, height, pixels }) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) raw.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'id2-build-test-'));
  compositions = path.join(work, 'compositions');
  fs.mkdirSync(compositions);
  fs.writeFileSync(path.join(compositions, 'shapes.mjs'), SHAPES_MODULE);
  fs.writeFileSync(path.join(compositions, 'mark.mjs'), MARK_MODULE);
  fresh = path.join(work, 'fresh');
  const result = runBuild('--compositions', compositions, '--root', fresh);
  assert.equal(result.status, 0, result.stderr);
});

after(() => {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('build.mjs', () => {
  test('writes the SVG outputs as UTF-8 with LF line endings and a trailing newline', () => {
    assert.equal(fs.readFileSync(path.join(fresh, 'art', 'shape.svg'), 'utf8'), svgDocument(SHAPE));
    assert.equal(fs.readFileSync(path.join(fresh, 'other', 'mark.svg'), 'utf8'), svgDocument(MARK));
  });

  test('renders the PNG outputs at their pixel size, transparent unless a background is given', () => {
    const png = fs.readFileSync(path.join(fresh, 'art', 'png', 'shape-64.png'));
    assert.deepEqual([readPngInfo(png).width, readPngInfo(png).height], [64, 64]);
    assert.deepEqual(pixelAt(png, 0, 0)[3], 0);
    assert.deepEqual(pixelAt(png, 32, 32), [0x1e, 0x5a, 0xa8, 255]);

    const tile = fs.readFileSync(path.join(fresh, 'art', 'png', 'shape-tile-48.png'));
    assert.deepEqual([readPngInfo(tile).width, readPngInfo(tile).height], [48, 48]);
    assert.deepEqual(pixelAt(tile, 0, 0), [255, 255, 255, 255]);
    assert.deepEqual(pixelAt(tile, 24, 24), [0x1e, 0x5a, 0xa8, 255]);
  });

  test('--check passes on fresh output', () => {
    const result = runBuild('--check', '--compositions', compositions, '--root', fresh);
    assert.equal(result.status, 0, result.stderr);
  });

  test('--check ignores line endings', () => {
    const root = copyOutputs('crlf');
    const file = path.join(root, 'other', 'mark.svg');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n/g, '\r\n'));
    const result = runBuild('--check', '--compositions', compositions, '--root', root, 'mark');
    assert.equal(result.status, 0, result.stderr);
  });

  test('--check fails after an SVG edit', () => {
    const root = copyOutputs('svg-edit');
    const file = path.join(root, 'art', 'shape.svg');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('#1e5aa8', '#1e5aa9'));
    const result = runBuild('--check', '--compositions', compositions, '--root', root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^art\/shape\.svg: differs from the generated output/m);
  });

  test('--check fails after a PNG is removed', () => {
    const root = copyOutputs('png-removed');
    fs.rmSync(path.join(root, 'art', 'png', 'shape-64.png'));
    const result = runBuild('--check', '--compositions', compositions, '--root', root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^art\/png\/shape-64\.png: missing/m);
  });

  test('--check fails when a PNG has other dimensions', () => {
    const root = copyOutputs('png-size');
    fs.copyFileSync(path.join(root, 'art', 'png', 'shape-tile-48.png'), path.join(root, 'art', 'png', 'shape-64.png'));
    const result = runBuild('--check', '--compositions', compositions, '--root', root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^art\/png\/shape-64\.png: is 48x48, expected 64x64/m);
  });

  test('--check fails when a PNG\'s pixels change', () => {
    const root = copyOutputs('png-pixels');
    const file = path.join(root, 'art', 'png', 'shape-64.png');
    const image = decodePng(fs.readFileSync(file));
    for (let y = 20; y < 26; y++) {
      for (let x = 20; x < 26; x++) image.pixels.set([255, 136, 0, 255], (y * image.width + x) * 4);
    }
    fs.writeFileSync(file, encodePng(image));
    const result = runBuild('--check', '--compositions', compositions, '--root', root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^art\/png\/shape-64\.png: differs from a fresh render in 36 of 4096 pixels/m);
  });

  test('--check compares pixels, not bytes', () => {
    const root = copyOutputs('png-bytes');
    const file = path.join(root, 'art', 'png', 'shape-64.png');
    const original = fs.readFileSync(file);
    const reencoded = encodePng(decodePng(original));
    assert.notDeepEqual(reencoded, original);
    fs.writeFileSync(file, reencoded);
    const result = runBuild('--check', '--compositions', compositions, '--root', root);
    assert.equal(result.status, 0, result.stderr);
  });

  test('a named composition touches only its own outputs', () => {
    const root = path.join(work, 'named');
    const result = runBuild('--compositions', compositions, '--root', root, 'mark');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readdirSync(root), ['other']);
  });

  test('the same path from two modules is an error', () => {
    const dir = path.join(work, 'duplicates');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'first.mjs'), DUPLICATE_MODULE);
    fs.writeFileSync(path.join(dir, 'second.mjs'), DUPLICATE_MODULE);
    const root = path.join(work, 'duplicates-out');
    const result = runBuild('--compositions', dir, '--root', root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /^dup\/same\.svg: written by both first and second/m);
    assert.equal(fs.existsSync(root), false);
  });
});

describe('lib/svg.mjs', () => {
  test('svgDocument always emits xmlns, width, height, viewBox and a title', () => {
    const svg = svgDocument({ width: 12, height: 4, title: 'Disk & "2"', body: '<path d="M0 0h1v1H0z"/>' });
    assert.equal(svg, [
      '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="4" viewBox="0 0 12 4">',
      '  <title>Disk &amp; &quot;2&quot;</title>',
      '  <path d="M0 0h1v1H0z"/>',
      '</svg>',
      '',
    ].join('\n'));
    assert.throws(() => svgDocument({ width: 12, height: 4, title: ' ' }), /title/);
    assert.throws(() => svgDocument({ width: 12, height: 4, title: 'x', attributes: { viewBox: '0 0 1 1' } }), /viewBox/);
  });

  test('num formats compactly without float noise', () => {
    assert.equal(num(0.1 + 0.2), '0.3');
    assert.equal(num(2.5), '2.5');
    assert.equal(num(4), '4');
    assert.equal(num(-0.0001), '0');
    assert.equal(num(1 / 3, 2), '0.33');
    assert.equal(attrs({ x: 0.1 * 3, fill: '#fff', hidden: false, id: null }), ' x="0.3" fill="#fff"');
  });
});
