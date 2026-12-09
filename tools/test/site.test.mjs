// Tests for the GitHub Pages site: the assets tools/compositions/site.mjs
// declares, the head of docs/index.html, and docs/404.html, which is served at
// any path and so inlines the marks the composition draws. How the pages look
// is judged in the visual review of the rendered previews.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import site, { notFoundFavicon, notFoundIcon } from '../compositions/site.mjs';
import { SITE_URL } from '../lib/site.mjs';

const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');

function page(name) {
  return fs.readFileSync(path.join(DOCS, name), 'utf8').replace(/\r\n?/g, '\n');
}

/** Every start tag as { tag, ...attributes }, in document order. */
function tagsOf(html) {
  return [...html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)].map(([, tag, source]) => ({
    tag: tag.toLowerCase(),
    ...Object.fromEntries([...source.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])),
  }));
}

/** The text without indentation and blank lines, so markup compares wherever it is nested. */
function lines(text) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).join('\n');
}

describe('site', () => {
  test('declares the social card, the touch icon and the favicon fallback at their platform sizes', () => {
    const entries = new Map(site().map((entry) => [entry.path, entry]));
    for (const file of entries.keys()) assert.ok(file.startsWith('docs/assets/'), `${file} is a site asset`);
    const card = entries.get('docs/assets/social-card.png').render;
    assert.deepEqual([card.from, card.width, card.height], ['docs/assets/social-card.svg', 1280, 640]);
    assert.match(entries.get('docs/assets/social-card.svg').svg, /^<svg [^>]*width="1280" height="640" viewBox="0 0 1280 640"/);
    const touch = entries.get('docs/assets/apple-touch-icon.png').render;
    assert.deepEqual([touch.width, touch.height], [180, 180]);
    assert.ok(touch.background, 'the apple-touch-icon is opaque');
    const fallback = entries.get('docs/assets/favicon-32.png').render;
    assert.deepEqual([fallback.from, fallback.width, fallback.height], ['docs/assets/favicon.svg', 32, 32]);
  });

  test('the page head gives crawlers absolute URLs on SITE_URL, and everything else stays relative', () => {
    const html = page('index.html');
    assert.match(html, /^<!DOCTYPE html>\n<html lang="en">/);
    assert.match(html, /<title>[^<]+<\/title>/);
    const tags = tagsOf(html);
    const meta = new Map(tags.filter((tag) => tag.tag === 'meta').map((tag) => [tag.property ?? tag.name, tag.content]));
    assert.ok(meta.get('description'), 'a description');
    assert.equal(tags.find((tag) => tag.rel === 'canonical').href, SITE_URL);
    assert.equal(meta.get('og:url'), SITE_URL);
    assert.equal(meta.get('og:image'), `${SITE_URL}assets/social-card.png`);
    assert.equal(meta.get('twitter:image'), `${SITE_URL}assets/social-card.png`);
    assert.deepEqual([meta.get('og:image:width'), meta.get('og:image:height')], ['1280', '640']);
    assert.equal(meta.get('twitter:card'), 'summary_large_image');
    const themes = tags.filter((tag) => tag.name === 'theme-color').map((tag) => tag.media).sort();
    assert.deepEqual(themes, ['(prefers-color-scheme: dark)', '(prefers-color-scheme: light)']);
    const icons = tags.filter((tag) => tag.rel === 'icon' || tag.rel === 'apple-touch-icon').map((tag) => tag.href);
    assert.deepEqual(icons, ['assets/favicon-32.png', 'assets/favicon.svg', 'assets/apple-touch-icon.png']);
    for (const tag of tags) {
      for (const name of ['src', 'href']) {
        if (tag[name]?.startsWith(SITE_URL) && tag.rel !== 'canonical') {
          assert.fail(`<${tag.tag} ${name}="${tag[name]}"> must be relative, so the site works under any base path`);
        }
      }
    }
  });

  test('the 404 page inlines the marks the composition draws and links home absolutely', () => {
    const html = page('404.html');
    assert.ok(lines(html).includes(lines(notFoundIcon())), 'docs/404.html inlines the output of notFoundIcon()');
    const tags = tagsOf(html);
    assert.equal(tags.find((tag) => tag.rel === 'icon').href, notFoundFavicon(), 'docs/404.html uses notFoundFavicon() as its icon');
    assert.ok(tags.some((tag) => tag.tag === 'a' && tag.href === SITE_URL), 'a link home to SITE_URL');
    assert.ok(!tags.some((tag) => ['img', 'script'].includes(tag.tag) || tag.rel === 'stylesheet'), 'nothing that loads by path');
  });
});
