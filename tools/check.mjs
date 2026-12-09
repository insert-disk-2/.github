#!/usr/bin/env node
/**
 * Static checks for the repository's rules. No npm packages; SVG well-formedness
 * comes from the .NET XML parser in PowerShell 7.
 *
 * CLI
 *   node tools/check.mjs [--root <dir>] [path ...]
 *     Checks the files below the paths (relative to the current directory), or the
 *     whole root if no path is given. Directories named .git, .picard, temp and
 *     node_modules are skipped, and so is <root>/temp/preview. Prints one
 *     `path: rule: detail` line per finding and exits 1 if there is any.
 *     --root defaults to the repository that contains this script. References are
 *     resolved against the file system below it, whatever paths are checked.
 *
 * Rules
 *   SVG files (.svg)
 *     svg-xml       well-formed XML: all SVGs are parsed in one pwsh call with
 *                   System.Xml.XmlDocument and XmlResolver = $null. A missing
 *                   pwsh is a finding, not a skip.
 *     svg-root      the root is <svg> in the SVG namespace, with a positive
 *                   numeric width and height and a four-number viewBox
 *     svg-title     the file has a non-empty <title>
 *     svg-element   no text, tspan, textPath, font, font-face, image, script,
 *                   foreignObject, iframe or a element
 *     svg-doctype   no DOCTYPE and no ENTITY declaration
 *     svg-font      no font-family, @font-face or @import
 *     svg-href      href and xlink:href only point to #id
 *     svg-url       url( only in the form url(#id)
 *     svg-data      no data: URL
 *     svg-event     no on* attribute
 *     svg-size      at most 150 KB
 *   Markdown and HTML (.md, .html); in Markdown, fenced code blocks, inline code
 *   and comments are ignored, in HTML comments
 *     link          every relative src, href, srcset candidate and Markdown link,
 *                   image or link definition resolves to an existing file, with
 *                   names compared case-sensitively as on GitHub and Pages. In
 *                   HTML a directory needs an index.html. Allowed schemes are
 *                   http:, https: and mailto:, plus data: in HTML; references
 *                   that start with # are skipped.
 *     link-root     no root-absolute references (starting with /)
 *     link-404      docs/404.html has no relative references at all
 *     site-url      URLs on insert-disk-2.github.io start with SITE_URL from
 *                   tools/lib/site.mjs. In files inside docs/ they must also map
 *                   to an existing file under docs/, where a URL ending in /
 *                   maps to its index.html. This rule covers every text file.
 *     md-html       Markdown has no style=, class=, <style>, <script> or <iframe>
 *     img-alt       every <img> and Markdown image has a non-empty alt text
 *   Text files (.md, .html, .css, .yml, .yaml, .svg)
 *     umlaut        no German umlaut or sharp s, also not as an HTML entity; the
 *                   repository is English only
 *     placeholder   no placeholder marker: the to-do, fix-me and to-be-decided
 *                   tags, filler Latin, "[insert" brackets, the example domain
 *                   or YOUR_ variables (see PLACEHOLDERS)
 *
 * Library
 *   checkPaths(paths, { root, cwd }) -> { findings: [{ path, rule, line, detail }], files }
 *     `line` is 0 for findings about the whole file; `detail` already names the
 *     line. `files` is the number of text files checked.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SITE_URL } from './lib/site.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXCLUDED_DIRS = new Set(['.git', '.picard', 'temp', 'node_modules']);
const TEXT_EXTENSIONS = new Set(['.md', '.html', '.css', '.yml', '.yaml', '.svg']);
const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_MAX_BYTES = 150 * 1024;
const FORBIDDEN_SVG_ELEMENTS = new Set(['text', 'tspan', 'textpath', 'font', 'font-face', 'image', 'script', 'foreignobject', 'iframe', 'a']);
const UMLAUTS = /[\xe4\xf6\xfc\xc4\xd6\xdc\xdf]|&(?:[aouAOU]uml|szlig);/g;
const PLACEHOLDERS = [/\bTODO/g, /\bTBD/g, /\bFIXME/g, /lorem ipsum/gi, /\[INSERT/gi, /example\.com/gi, /YOUR_/g];
const SITE_HOST_URL = /(?:\bhttps?:)?\/\/insert-disk-2\.github\.io\b[^\s"'<>()[\]{}|\\^`]*/gi;
const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const BYTE_ORDER_MARK = 0xfeff;

const XML_SCRIPT = `
$ErrorActionPreference = 'Stop'
$utf8 = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = $utf8
$reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8)
$list = $reader.ReadToEnd() -split "\`n"
for ($i = 0; $i -lt $list.Count; $i++) {
  $file = $list[$i].Trim()
  if ($file -eq '') { continue }
  $stream = $null
  try {
    $stream = [System.IO.File]::OpenRead($file)
    $document = [System.Xml.XmlDocument]::new()
    $document.XmlResolver = $null
    $document.Load($stream)
  } catch {
    $exception = $_.Exception
    while ($exception.InnerException) { $exception = $exception.InnerException }
    [Console]::Out.WriteLine("$i\`t" + ($exception.Message -replace '\\s+', ' '))
  } finally {
    if ($stream) { $stream.Dispose() }
  }
}
`;

// ---------------------------------------------------------------------------
// Helpers

function toPosix(relative) {
  return relative.split(path.sep).join('/');
}

function blank(text) {
  return text.replace(/[^\n]/g, ' ');
}

function lineOf(text, index) {
  let line = 1;
  for (let i = text.indexOf('\n'); i !== -1 && i < index; i = text.indexOf('\n', i + 1)) line++;
  return line;
}

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, name) => {
    const lower = name.toLowerCase();
    if (lower.startsWith('#x')) return String.fromCodePoint(parseInt(lower.slice(2), 16));
    if (lower.startsWith('#')) return String.fromCodePoint(parseInt(lower.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[lower];
  });
}

function localName(name) {
  return name.includes(':') ? name.slice(name.indexOf(':') + 1) : name;
}

function parseAttributes(source) {
  const attributes = [];
  for (const match of source.matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
    const raw = match[2] ?? match[3] ?? match[4];
    attributes.push({ name: match[1], value: raw === undefined ? null : decodeEntities(raw) });
  }
  return attributes;
}

/** Start tags with their attributes; comments should be blanked out first. */
function startTags(text) {
  const pattern = /<([A-Za-z_][\w.:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g;
  return [...text.matchAll(pattern)].map((match) => ({
    name: match[1],
    localName: localName(match[1]),
    attributes: parseAttributes(match[2]),
    index: match.index,
  }));
}

class Directories {
  #cache = new Map();

  list(dir) {
    if (!this.#cache.has(dir)) {
      let names = null;
      try {
        names = fs.readdirSync(dir);
      } catch {
        names = null;
      }
      this.#cache.set(dir, names);
    }
    return this.#cache.get(dir);
  }

  /** Why `target` does not resolve below `root` with exact names, or null if it does. */
  problem(root, target, { html }) {
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) return 'points outside the repository';
    let current = root;
    for (const segment of relative === '' ? [] : relative.split(path.sep)) {
      const names = this.list(current);
      if (names === null) return 'does not exist';
      if (!names.includes(segment)) {
        const other = names.find((name) => name.toLowerCase() === segment.toLowerCase());
        return other ? `does not exist; the case differs from ${toPosix(path.relative(root, path.join(current, other)))}` : 'does not exist';
      }
      current = path.join(current, segment);
    }
    if (!html || !fs.statSync(current).isDirectory()) return null;
    return this.list(current).includes('index.html') ? null : 'is a directory without index.html';
  }
}

// ---------------------------------------------------------------------------
// Rules. Each one reports through add(rule, line, message); line 0 means the
// whole file.

function checkText(text, add) {
  for (const match of text.matchAll(UMLAUTS)) {
    add('umlaut', lineOf(text, match.index), `"${match[0]}"; the repository is English only`);
  }
  for (const pattern of PLACEHOLDERS) {
    for (const match of text.matchAll(pattern)) {
      add('placeholder', lineOf(text, match.index), `"${match[0]}" marks unfinished text`);
    }
  }
}

function checkSiteUrls(text, add, context) {
  for (const match of text.matchAll(SITE_HOST_URL)) {
    const url = match[0].replace(/[.,;:!?]+$/, '');
    const line = lineOf(text, match.index);
    if (!url.startsWith(SITE_URL)) {
      add('site-url', line, `${url} does not start with SITE_URL ${SITE_URL}`);
      continue;
    }
    if (!context.insideDocs) continue;
    let rest = url.slice(SITE_URL.length).replace(/[?#].*$/, '');
    try {
      rest = decodeURIComponent(rest);
    } catch {
      add('site-url', line, `${url} is not a valid URL`);
      continue;
    }
    if (rest === '' || rest.endsWith('/')) rest += 'index.html';
    const problem = context.directories.problem(context.root, path.join(context.root, 'docs', ...rest.split('/')), { html: true });
    if (problem) add('site-url', line, `${url} maps to docs/${rest}, which ${problem}`);
  }
}

function checkReference(value, line, add, context) {
  const reference = value.trim();
  if (reference === '') {
    add('link', line, 'empty reference');
    return;
  }
  if (reference.startsWith('#')) return;
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(reference);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === 'http' || name === 'https' || name === 'mailto' || (name === 'data' && context.html)) return;
    add('link', line, `${reference} uses the unsupported scheme "${scheme[1]}:"`);
    return;
  }
  if (reference.startsWith('/')) {
    add('link-root', line, `${reference} is root-absolute; use a relative path`);
    return;
  }
  if (context.is404) {
    add('link-404', line, `${reference} is relative, but docs/404.html is served at any path; use an absolute SITE_URL link or inline the content`);
    return;
  }
  let target = reference.replace(/[?#].*$/, '');
  if (target === '') return;
  if (target.includes('\\')) {
    add('link', line, `${reference} uses backslashes; use "/"`);
    return;
  }
  try {
    target = decodeURIComponent(target);
  } catch {
    add('link', line, `${reference} is not a valid URL`);
    return;
  }
  const problem = context.directories.problem(context.root, path.resolve(context.dir, target), { html: context.html });
  if (problem) add('link', line, `${reference} ${problem}`);
}

function checkTags(text, add, context) {
  for (const tag of startTags(text)) {
    const line = lineOf(text, tag.index);
    for (const { name, value } of tag.attributes) {
      const attribute = localName(name).toLowerCase();
      if (value === null) continue;
      if (attribute === 'src' || attribute === 'href') checkReference(value, line, add, context);
      if (attribute === 'srcset') {
        for (const candidate of value.split(',')) {
          const url = candidate.trim().split(/\s+/)[0];
          if (url) checkReference(url, line, add, context);
        }
      }
    }
    if (tag.name.toLowerCase() === 'img') {
      const alt = tag.attributes.find((attribute) => attribute.name.toLowerCase() === 'alt');
      if (!alt || alt.value === null || alt.value.trim() === '') {
        const src = tag.attributes.find((attribute) => attribute.name.toLowerCase() === 'src')?.value;
        add('img-alt', line, `<img${src ? ` src="${src}"` : ''}> needs a non-empty alt`);
      }
    }
  }
}

function stripMarkdownCode(text) {
  const lines = text.split('\n');
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    if (fence) {
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(lines[i]);
      if (close && close[1][0] === fence.char && close[1].length >= fence.length) fence = null;
      lines[i] = blank(lines[i]);
      continue;
    }
    const open = /^\s*(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = { char: open[1][0], length: open[1].length };
      lines[i] = blank(lines[i]);
    }
  }
  return lines
    .join('\n')
    .replace(/(?<!`)(`+)(?!`)[\s\S]*?[^`]\1(?!`)/g, blank)
    .replace(/<!--[\s\S]*?(?:-->|$)/g, blank);
}

const MARKDOWN_LINK = /(!?)\[((?:[^[\]\\]|\\.|\[(?:[^[\]\\]|\\.)*\])*)\]\(\s*(<[^<>\n]*>|(?:[^\s()\\]|\\.|\((?:[^\s()\\]|\\.)*\))+)?(?:\s+(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\)))?\s*\)/g;
const MARKDOWN_DEFINITION = /^[ \t]{0,3}\[([^\]\n]+)\]:[ \t]*(<[^<>\n]*>|\S+)/gm;

function markdownTarget(raw) {
  if (raw === undefined) return '';
  const unwrapped = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
  return unwrapped.replace(/\\(.)/g, '$1');
}

function checkMarkdownLinks(text, offset, source, add, context) {
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const line = lineOf(source, offset + match.index);
    const target = markdownTarget(match[3]);
    if (match[1] === '!' && match[2].trim() === '') add('img-alt', line, `image ${target} needs a non-empty alt text`);
    checkReference(target, line, add, context);
    checkMarkdownLinks(match[2], offset + match.index + match[1].length + 1, source, add, context);
  }
}

function checkMarkdown(text, add, context) {
  const visible = stripMarkdownCode(text);
  for (const match of visible.matchAll(/(?:^|\s)(style|class)\s*=|<(style|script|iframe)\b/gim)) {
    const label = match[1] ? `${match[1].toLowerCase()}=` : `<${match[2].toLowerCase()}>`;
    add('md-html', lineOf(visible, match.index + match[0].search(/\S/)), `${label} is not allowed in Markdown; GitHub strips it`);
  }
  checkTags(visible, add, context);
  checkMarkdownLinks(visible, 0, visible, add, context);
  for (const match of visible.matchAll(MARKDOWN_DEFINITION)) {
    if (!match[1].startsWith('^')) checkReference(markdownTarget(match[2]), lineOf(visible, match.index), add, context);
  }
  checkSiteUrls(visible, add, context);
}

function checkHtml(text, add, context) {
  const withoutComments = text.replace(/<!--[\s\S]*?(?:-->|$)/g, blank);
  const markup = withoutComments.replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi, (match, open, name, body, close) => open + blank(body) + close);
  checkTags(markup, add, context);
  checkSiteUrls(withoutComments, add, context);
}

function checkSvg(text, size, add) {
  if (size > SVG_MAX_BYTES) add('svg-size', 0, `${(size / 1024).toFixed(1)} KB is above the limit of ${SVG_MAX_BYTES / 1024} KB`);
  for (const match of text.matchAll(/<!(DOCTYPE|ENTITY)\b/gi)) {
    add('svg-doctype', lineOf(text, match.index), `<!${match[1]}> is not allowed`);
  }
  for (const match of text.matchAll(/font-family|@font-face|@import/gi)) {
    add('svg-font', lineOf(text, match.index), `${match[0]} is not allowed; lettering must be geometry`);
  }
  for (const match of text.matchAll(/url\(/gi)) {
    const call = /^url\([^)\n]*\)?/i.exec(text.slice(match.index))[0];
    if (!/^url\(#[^\s)'"]+\)$/i.test(call)) add('svg-url', lineOf(text, match.index), `${call} must have the form url(#id)`);
  }
  for (const match of text.matchAll(/\bdata:/gi)) {
    add('svg-data', lineOf(text, match.index), 'data: URLs are not allowed');
  }

  const markup = text.replace(/<!--[\s\S]*?(?:-->|$)/g, blank).replace(/<\?[\s\S]*?(?:\?>|$)/g, blank);
  const tags = startTags(markup);
  const root = tags[0];
  if (!root || root.localName !== 'svg') {
    add('svg-root', root ? lineOf(markup, root.index) : 0, root ? `the root element is <${root.name}>, not <svg>` : 'no root element');
  } else {
    const line = lineOf(markup, root.index);
    const attribute = (name) => root.attributes.find((item) => item.name === name)?.value ?? null;
    const prefix = root.name.includes(':') ? root.name.slice(0, root.name.indexOf(':')) : null;
    if (attribute(prefix ? `xmlns:${prefix}` : 'xmlns') !== SVG_NS) {
      add('svg-root', line, `the root <svg> is not in the SVG namespace (xmlns="${SVG_NS}")`);
    }
    for (const name of ['width', 'height']) {
      const value = attribute(name);
      const number = value === null ? '' : value.trim().replace(/px$/, '');
      if (value === null) add('svg-root', line, `the root <svg> has no ${name}`);
      else if (!NUMBER.test(number) || !(Number(number) > 0)) add('svg-root', line, `the root ${name}="${value}" is not a positive number`);
    }
    const viewBox = attribute('viewBox');
    const box = viewBox === null ? [] : viewBox.trim().split(/[\s,]+/);
    if (viewBox === null) add('svg-root', line, 'the root <svg> has no viewBox');
    else if (box.length !== 4 || !box.every((item) => NUMBER.test(item)) || !(Number(box[2]) > 0 && Number(box[3]) > 0)) {
      add('svg-root', line, `the root viewBox="${viewBox}" is not four numbers with a positive width and height`);
    }
  }

  const title = /<(?:[\w.-]+:)?title(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?title\s*>/.exec(markup);
  if (!title || title[1].replace(/<!\[CDATA\[|\]\]>/g, '').trim() === '') add('svg-title', 0, 'the file needs a non-empty <title>');

  for (const tag of tags) {
    const line = lineOf(markup, tag.index);
    if (FORBIDDEN_SVG_ELEMENTS.has(tag.localName.toLowerCase())) add('svg-element', line, `<${tag.name}> is not allowed`);
    for (const { name, value } of tag.attributes) {
      const attribute = localName(name);
      if (/^on/i.test(attribute)) add('svg-event', line, `${name} on <${tag.name}> is not allowed`);
      if (attribute.toLowerCase() === 'href' && !/^#[^\s#]+$/.test((value ?? '').trim())) {
        add('svg-href', line, `${name}="${value ?? ''}" on <${tag.name}> must point to #id`);
      }
    }
  }
}

function checkXml(svgFiles, report) {
  if (svgFiles.length === 0) return;
  const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(XML_SCRIPT, 'utf16le').toString('base64')], {
    input: svgFiles.join('\n'),
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  let failure = null;
  if (result.error?.code === 'ENOENT') failure = 'not checked: pwsh (PowerShell 7) was not found on PATH';
  else if (result.error) failure = `not checked: pwsh failed: ${result.error.message}`;
  else if (result.status !== 0) failure = `not checked: pwsh exited with ${result.status}: ${(result.stderr || '').trim().split('\n')[0]}`;
  if (failure) {
    for (const file of svgFiles) report(file, 'svg-xml', 0, failure);
    return;
  }
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = /^(\d+)\t(.*)$/.exec(line);
    if (match && svgFiles[Number(match[1])]) report(svgFiles[Number(match[1])], 'svg-xml', 0, match[2].trim());
  }
}

// ---------------------------------------------------------------------------
// Walk and run

function collectFiles(start, skipDir, into) {
  if (fs.statSync(start).isFile()) {
    into.add(start);
    return;
  }
  for (const entry of fs.readdirSync(start, { withFileTypes: true })) {
    const full = path.join(start, entry.name);
    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name) || path.relative(skipDir, full) === '') continue;
      collectFiles(full, skipDir, into);
    } else if (entry.isFile()) {
      into.add(full);
    }
  }
}

export function checkPaths(paths = [], { root = REPO_ROOT, cwd = process.cwd() } = {}) {
  root = path.resolve(root);
  const findings = [];
  const files = new Set();
  const starts = paths.length === 0 ? [root] : paths.map((item) => path.resolve(cwd, item));
  starts.forEach((start, index) => {
    if (fs.existsSync(start)) collectFiles(start, path.join(root, 'temp', 'preview'), files);
    else findings.push({ path: paths[index], rule: 'path', line: 0, detail: 'no such file or directory' });
  });

  const relativeTo = (file) => {
    const relative = toPosix(path.relative(root, file));
    return relative.startsWith('..') || path.isAbsolute(relative) ? toPosix(file) : relative;
  };
  const report = (file, rule, line, message) => {
    findings.push({ path: relativeTo(file), rule, line, detail: line > 0 ? `line ${line}: ${message}` : message });
  };
  const sorted = [...files].map((file) => [relativeTo(file), file]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  checkXml(sorted.filter(([rel]) => rel.toLowerCase().endsWith('.svg')).map(([, file]) => file), report);

  const directories = new Directories();
  let checked = 0;
  for (const [rel, file] of sorted) {
    const extension = path.extname(file).toLowerCase();
    if (!TEXT_EXTENSIONS.has(extension)) continue;
    checked++;
    const buffer = fs.readFileSync(file);
    let text = buffer.toString('utf8').replace(/\r\n?/g, '\n');
    if (text.charCodeAt(0) === BYTE_ORDER_MARK) text = text.slice(1);
    const add = (rule, line, message) => report(file, rule, line, message);
    const context = {
      root,
      dir: path.dirname(file),
      directories,
      html: extension === '.html',
      is404: rel === 'docs/404.html',
      insideDocs: rel.startsWith('docs/'),
    };
    checkText(text, add);
    if (extension === '.md') checkMarkdown(text, add, context);
    else if (extension === '.html') checkHtml(text, add, context);
    else checkSiteUrls(text, add, context);
    if (extension === '.svg') checkSvg(text, buffer.length, add);
  }

  const order = new Map(sorted.map(([rel], index) => [rel, index]));
  const position = new Map(findings.map((finding, index) => [finding, index]));
  findings.sort((a, b) => (order.get(a.path) ?? -1) - (order.get(b.path) ?? -1) || a.line - b.line || position.get(a) - position.get(b));
  return { findings, files: checked };
}

const USAGE = `Usage: node tools/check.mjs [--root <dir>] [path ...]

Checks the repository's rules (SVG constraints, links and asset paths in Markdown
and HTML, English only, no placeholders) below the paths, or everywhere.`;

function main() {
  const { values, positionals } = parseArgs({
    options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  const root = values.root ? path.resolve(values.root) : REPO_ROOT;
  const { findings, files } = checkPaths(positionals, { root });
  for (const { path: file, rule, detail } of findings) console.log(`${file}: ${rule}: ${detail}`);
  const count = `${files} ${files === 1 ? 'file' : 'files'}`;
  const found = `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}`;
  console.error(findings.length === 0 ? `checked ${count}: no findings` : `checked ${count}: ${found}`);
  return findings.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
