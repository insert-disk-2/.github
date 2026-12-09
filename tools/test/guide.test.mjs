// Tests for the brand guide: the figures tools/compositions/guide.mjs draws,
// the guide in brand/README.md, which must account for every brand file, and
// the copy deck in brand/descriptions.md, whose stated lengths must stay true.
// How the figures look is judged in the visual review of the rendered previews.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import guide from '../compositions/guide.mjs';
import { palette } from '../lib/palette.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n?/g, '\n');
}

function figures() {
  return new Map(guide().map((entry) => [entry.path, entry.svg]));
}

/** The horizontal and vertical edges of path data made of absolute M, L, H, V, A and Z. */
function straightEdges(d) {
  const edges = [];
  let current = null;
  let start = null;
  for (const [, command, args] of d.matchAll(/([MLHVAZ])([^MLHVAZ]*)/g)) {
    const n = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    let next;
    if (command === 'M') {
      start = current = [n[0], n[1]];
      continue;
    }
    if (command === 'L') next = [n[0], n[1]];
    else if (command === 'H') next = [n[0], current[1]];
    else if (command === 'V') next = [current[0], n[0]];
    else if (command === 'A') next = [n[5], n[6]];
    else next = start;
    if (command !== 'A') {
      if (next[1] === current[1] && next[0] !== current[0]) edges.push({ axis: 'y', at: next[1] });
      if (next[0] === current[0] && next[1] !== current[1]) edges.push({ axis: 'x', at: next[0] });
    }
    current = next;
  }
  return edges;
}

/** The quoted texts of a Markdown file, each with the first line after it that isn't blank. */
function quotes(markdown) {
  const lines = markdown.split('\n');
  const found = [];
  let i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith('>')) {
      i++;
      continue;
    }
    const start = i;
    while (i < lines.length && lines[i].startsWith('>')) i++;
    const text = lines.slice(start, i).map((line) => line.replace(/^> ?/, '')).join('\n');
    let next = i;
    while (next < lines.length && lines[next].trim() === '') next++;
    found.push({ text, line: start + 1, after: lines[next] ?? '' });
  }
  return found;
}

/** Brand files below brand/ as paths relative to it, without the Markdown documents. */
function brandFiles(dir = path.join(ROOT, 'brand'), prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return brandFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`);
    return entry.name.endsWith('.md') ? [] : [`${prefix}${entry.name}`];
  });
}

describe('guide figures', () => {
  test('draw the palette once and every lettered figure for light and for dark backgrounds', () => {
    const paths = [...figures().keys()].sort();
    const expected = ['brand/guide/palette.svg'];
    for (const name of ['construction', 'sizes', 'specimen']) expected.push(`brand/guide/${name}-dark.svg`, `brand/guide/${name}-light.svg`);
    assert.deepEqual(paths, expected.sort());
  });

  test('the palette shows every role in its colour and names it with its hex code', () => {
    const svg = figures().get('brand/guide/palette.svg');
    const fills = new Set([...svg.matchAll(/\bfill="([^"]*)"/g)].map((match) => match[1]));
    const title = /<title>([^<]*)<\/title>/.exec(svg)[1];
    for (const [role, hex] of Object.entries(palette)) {
      assert.ok(fills.has(hex), `${role} ${hex} is drawn`);
      assert.match(title, new RegExp(`\\b${role} ${hex}\\b`), `the title names ${role}`);
    }
  });

  test('keep every straight edge on a whole pixel', () => {
    for (const [file, svg] of figures()) {
      assert.match(svg, /^<svg [^>]*width="800"/, `${file} is 800 px wide`);
      for (const [, d] of svg.matchAll(/<path\b[^>]*\bd="([^"]*)"/g)) {
        for (const edge of straightEdges(d)) assert.ok(Number.isInteger(edge.at), `${file}: edge at ${edge.axis} = ${edge.at}`);
      }
    }
  });
});

describe('brand guide', () => {
  test('links to or shows every file in brand/', () => {
    const guideText = read('brand/README.md');
    const files = brandFiles();
    assert.ok(files.length > 0);
    for (const file of files) {
      const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      assert.ok(new RegExp(`(?:\\]\\(|src="|srcset=")${escaped}[)"]`).test(guideText), `brand/README.md links to or shows ${file}`);
    }
  });
});

describe('copy deck', () => {
  const deck = read('brand/descriptions.md');

  test('states the true length of every text', () => {
    const found = quotes(deck);
    assert.ok(found.length >= 10, 'the copy deck has its texts');
    for (const { text, line, after } of found) {
      assert.match(after, /^Length: /, `the text at line ${line} is followed by its length`);
      const claims = [...after.matchAll(/(\d+) (characters|words)\b/g)];
      assert.ok(claims.length > 0, `line ${line}: the length names characters or words`);
      for (const [, count, unit] of claims) {
        const actual = unit === 'characters' ? [...text].length : text.trim().split(/\s+/).length;
        assert.equal(Number(count), actual, `line ${line}: ${count} ${unit}`);
      }
    }
  });

  test('keeps the organization description to one sentence under 160 characters', () => {
    const section = deck.split(/^### /m).find((part) => part.startsWith('Organization description\n'));
    assert.ok(section, 'the copy deck has an organization description');
    const [{ text }] = quotes(section);
    assert.ok([...text].length < 160, `${[...text].length} characters`);
    assert.match(text, /^[^.!?\n]+[.!?]$/, 'one sentence');
  });

  test('gives topics that GitHub accepts', () => {
    const match = /^Topics\b[^\n]*\n\n```text\n([^\n]*)\n```/m.exec(deck);
    assert.ok(match, 'the copy deck lists the topics in a text block');
    const topics = match[1].split(' ');
    assert.ok(topics.length > 0 && topics.length <= 20, `${topics.length} topics; GitHub allows up to 20`);
    assert.equal(new Set(topics).size, topics.length, 'no topic twice');
    for (const topic of topics) assert.match(topic, /^[a-z0-9][a-z0-9-]{0,49}$/, `${topic}: lowercase letters, numbers and hyphens, at most 50 characters`);
  });
});
