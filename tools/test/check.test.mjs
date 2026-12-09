// Tests for tools/check.mjs. The fixture trees are written to a temporary
// directory at runtime; no deliberately broken file is kept in the repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CHECK = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), 'check.mjs');

const SVG_ROOT = 'xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"';
const svg = (body, root = SVG_ROOT) => `<svg ${root}>${body}</svg>\n`;
const page = (body, head = '') => `<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Fixture</title>${head}</head>\n<body>${body}</body>\n</html>\n`;
// Built from parts so that this file itself contains no such marker.
const UMLAUT = String.fromCharCode(0xfc);
const PLACEHOLDER = ['TO', 'DO'].join('');

// Each file breaks exactly one rule.
const BAD = {
  'svg/malformed.svg': [svg('<title>Malformed</title><rect>'), 'svg-xml'],
  'svg/no-namespace.svg': [svg('<title>No namespace</title>', 'width="10" height="10" viewBox="0 0 10 10"'), 'svg-root'],
  'svg/no-viewbox.svg': [svg('<title>No viewBox</title>', 'xmlns="http://www.w3.org/2000/svg" width="10" height="10"'), 'svg-root'],
  'svg/no-title.svg': [svg('<rect width="10" height="10"/>'), 'svg-title'],
  'svg/text.svg': [svg('<title>Text</title><text x="0" y="8">Hi</text>'), 'svg-element'],
  'svg/doctype.svg': [`<!DOCTYPE svg [<!ENTITY name "Doctype">]>\n${svg('<title>&name;</title>')}`, 'svg-doctype'],
  'svg/font.svg': [svg('<title>Font</title><style>rect { font-family: serif }</style>'), 'svg-font'],
  'svg/href.svg': [svg('<title>Href</title><use href="other.svg#shape"/>'), 'svg-href'],
  'svg/url.svg': [svg('<title>Url</title><rect width="10" height="10" fill="url(other.svg#paint)"/>'), 'svg-url'],
  'svg/data.svg': [svg('<title>Data</title><!-- data:image/png;base64,AAAA -->'), 'svg-data'],
  'svg/event.svg': [svg('<title>Event</title><rect width="10" height="10" onclick="void 0"/>'), 'svg-event'],
  'svg/large.svg': [svg(`<title>Large</title><path d="${'M0 0h1v1H0z'.repeat(15000)}"/>`), 'svg-size'],
  'md/missing.md': ['[Missing](nope.md)\n', 'link'],
  'md/case.md': ['![Logo](Image.svg)\n', 'link'],
  'md/root.md': ['[Home](/README.md)\n', 'link-root'],
  'md/site.md': ['[Site](https://insert-disk-2.github.io/wrong/)\n', 'site-url'],
  'md/style.md': ['<p style="color: red">Red</p>\n', 'md-html'],
  'md/alt.md': ['<img src="image.svg">\n', 'img-alt'],
  'md/alt-image.md': ['![](image.svg)\n', 'img-alt'],
  'docs/404.html': [page('<a href="index.html">Home</a>'), 'link-404'],
  'docs/index.html': [page('<p>Index</p>', '<link rel="canonical" href="https://insert-disk-2.github.io/.github/missing.html">'), 'site-url'],
  'text/umlaut.yml': [`name: Gr${UMLAUT}n\n`, 'umlaut'],
  'text/placeholder.css': [`/* ${PLACEHOLDER}: colours */\n`, 'placeholder'],
  '.github/broken.md': ['[Guide](missing-guide.md)\n', 'link'],
};

const BAD_EXTRAS = {
  'md/image.svg': svg('<title>Image</title>'),
  '.git/bad.md': '[x](nope.md)\n',
  '.picard/bad.md': '[x](nope.md)\n',
  'temp/bad.md': '[x](nope.md)\n',
  'temp/preview/bad.md': '[x](nope.md)\n',
  'node_modules/package/bad.md': '[x](nope.md)\n',
};

const CLEAN = {
  'README.md': `# Fixture

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
  <img src="brand/logo-light.svg" alt="Fixture logo" width="320">
</picture>

See [the brand folder](brand/), [the profile](profile/README.md#profile "Profile"), [an anchor](#fixture),
[mail](mailto:studio@localhost), [the org](https://github.com/insert-disk-2) and [the site](https://insert-disk-2.github.io/.github/).
[![Icon](brand/icon.svg)](brand/README.md), the [brand guide][guide] and a footnote.[^1]

[guide]: <brand/README.md>
[^1]: A footnote, not a link.

\`\`\`text
[ignored](nope.md) <img src="nope.png"> <p style="color: red"> /root.md
\`\`\`

Inline \`<script src="nope.js">\` and \`[ignored](nope.md)\` stay ignored.
<!-- [commented out](nope.md) -->
`,
  'brand/README.md': '# Brand\n\n![Icon](icon.svg)\n\n[Back](../README.md)\n',
  'brand/icon.svg': svg([
    '<title>Icon</title>',
    '<defs><linearGradient id="paint"><stop offset="0" stop-color="#1e5aa8"/><stop offset="1" stop-color="#ff8800"/></linearGradient>',
    '<path id="shape" d="M0 0h10v10H0z"/></defs>',
    '<style>@media (prefers-reduced-motion: no-preference) { .cursor { animation: blink 1s steps(1) infinite } } @keyframes blink { 50% { opacity: 0 } }</style>',
    '<use href="#shape" fill="url(#paint)"/><path class="cursor" d="M2 8h6v1H2z"/>',
  ].join('\n')),
  'brand/logo-light.svg': svg('<title>Logo</title><path d="M0 0h10v10H0z"/>'),
  'brand/logo-dark.svg': svg('<title>Logo</title><path fill="#ffffff" d="M0 0h10v10H0z"/>'),
  'profile/README.md': '# Profile\n\n<img src="assets/banner.svg" alt="Banner" width="100%">\n\n[Home](../README.md)\n',
  'profile/assets/banner.svg': svg('<title>Banner</title>'),
  'docs/index.html': page([
    '<img src="assets/icon.svg" srcset="assets/icon.svg 1x, assets/icon.svg 2x" alt="Icon">',
    '<a href="./">Home</a> <a href="#main">Skip</a> <a href="https://github.com/insert-disk-2">GitHub</a>',
    '<!-- <img src="nope.png"> -->',
    '<img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Pixel">',
    '<script>const markup = \'<a href="nope.html">\';</script>',
  ].join('\n'), [
    '<link rel="canonical" href="https://insert-disk-2.github.io/.github/">',
    '<meta property="og:image" content="https://insert-disk-2.github.io/.github/assets/card.png">',
    '<link rel="icon" href="assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="assets/site.css">',
  ].join('\n')),
  'docs/404.html': page('<a href="https://insert-disk-2.github.io/.github/">Home</a><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><use href="#dot"/></svg>', '<style>body { margin: 0 }</style>'),
  'docs/assets/icon.svg': svg('<title>Icon</title>'),
  'docs/assets/card.png': 'not checked',
  'docs/assets/site.css': 'body { color: #1f2328; }\n',
  '.github/CONTRIBUTING.md': '# Contributing\n\nRead the [security policy](SECURITY.md).\n',
  '.github/SECURITY.md': '# Security\n',
  '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n',
};

let work;
let bad;
let clean;
let badFindings;

function writeTree(root, files) {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
}

function runCheck(root, args = [], env = process.env) {
  const result = spawnSync(process.execPath, [CHECK, '--root', root, ...args], { cwd: root, env, encoding: 'utf8', timeout: 120000 });
  const findings = result.stdout.split(/\r?\n/).filter(Boolean).map((line) => {
    const match = /^(.+?): ([a-z0-9-]+): (.*)$/.exec(line);
    assert.ok(match, `not a "path: rule: detail" line: ${line}`);
    return { path: match[1], rule: match[2], detail: match[3] };
  });
  return { status: result.status, findings, stderr: result.stderr };
}

function rulesFor(findings, file) {
  return [...new Set(findings.filter((finding) => finding.path === file).map((finding) => finding.rule))].sort();
}

before(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'id2-check-test-'));
  bad = path.join(work, 'bad');
  writeTree(bad, Object.fromEntries(Object.entries(BAD).map(([file, [content]]) => [file, content])));
  writeTree(bad, BAD_EXTRAS);
  clean = path.join(work, 'clean');
  writeTree(clean, CLEAN);
  const result = runCheck(bad);
  assert.equal(result.status, 1, result.stderr);
  badFindings = result.findings;
});

after(() => {
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('check.mjs', () => {
  for (const [file, [, rule]] of Object.entries(BAD)) {
    test(`${rule} flags ${file}`, () => {
      assert.deepEqual(rulesFor(badFindings, file), [rule], JSON.stringify(badFindings.filter((finding) => finding.path === file)));
    });
  }

  test('reports the parser message for malformed XML', () => {
    const finding = badFindings.find((item) => item.path === 'svg/malformed.svg');
    assert.match(finding.detail, /'rect' start tag .* does not match the end tag of 'svg'/);
  });

  test('reports a case mismatch with the existing name', () => {
    const finding = badFindings.find((item) => item.path === 'md/case.md');
    assert.match(finding.detail, /^line 1: Image\.svg does not exist; the case differs from md\/image\.svg$/);
  });

  test('flags nothing else, and nothing below .git, .picard, temp or node_modules', () => {
    const expected = new Set(Object.keys(BAD));
    assert.deepEqual(badFindings.filter((finding) => !expected.has(finding.path)), []);
  });

  test('a clean fixture set passes', () => {
    const result = runCheck(clean);
    assert.deepEqual(result.findings, []);
    assert.equal(result.status, 0, result.stderr);
  });

  test('limits the check to the given paths', () => {
    const result = runCheck(bad, ['md', 'text/umlaut.yml']);
    assert.equal(result.status, 1);
    assert.ok(result.findings.length > 0);
    for (const finding of result.findings) assert.match(finding.path, /^(md\/|text\/umlaut\.yml$)/);
  });

  test('a missing pwsh is a finding, not a skip', () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== 'PATH'));
    env.PATH = '';
    const result = runCheck(clean, ['brand/icon.svg'], env);
    assert.equal(result.status, 1);
    assert.deepEqual(result.findings, [{ path: 'brand/icon.svg', rule: 'svg-xml', detail: 'not checked: pwsh (PowerShell 7) was not found on PATH' }]);
  });
});
