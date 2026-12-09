#!/usr/bin/env node
/**
 * Renders SVG files and HTML pages with headless Chrome or Edge, driven over the
 * DevTools protocol with Node's built-in WebSocket. No npm packages.
 *
 * CLI
 *   node tools/render.mjs [--root <dir>] [path ...]
 *
 *   Paths are files or directories, relative to the current directory. Without
 *   paths it takes brand, profile and docs below the root and skips those that
 *   don't exist. Everything is written below <root>/temp/preview/:
 *   - SVGs: every SVG below the paths is shown as an <img> at 2x in both schemes,
 *     light on #ffffff and dark on #0d1117:
 *     temp/preview/<path without .svg>.<light|dark>.png
 *   - Pages: every .html page is loaded, waits for its fonts and is captured full
 *     height at widths 1440 and 390 in both schemes:
 *     temp/preview/<path without .html>.<1440|390>.<light|dark>.png
 *   - Contact sheets: every directory argument that contains SVGs gets
 *     temp/preview/<dir>/_sheet.<light|dark>.png. The sheet shows every SVG; square
 *     ones also appear as real 16, 32, 48, 64 and 128 px renders, with 16 and 32
 *     also shown 4x enlarged and pixelated.
 *   - Clearing: a directory argument clears and rewrites temp/preview/<dir>/; a
 *     file argument only overwrites its own outputs.
 *   - Exit code 1 on any SVG parse or load failure, failed page resource, console
 *     error or request that does not stay local. Local means file:, plus data:,
 *     blob: and about: URLs, which never leave the document. Note that Chrome
 *     fetches <link rel="icon"> targets, so an absolute icon URL fails here.
 *   --root defaults to the repository that contains this script.
 *
 *   The browser is CHROME_PATH if set, else Chrome, else Edge from the standard
 *   Windows paths (google-chrome or chromium on PATH elsewhere). It runs headless
 *   with a temporary profile that is removed afterwards, with
 *   --force-prefers-reduced-motion, so animated SVGs and pages show their resting
 *   state, and with every host name unresolvable, so nothing reaches the network.
 *
 * Library (used by tools/build.mjs)
 *   findBrowser(env = process.env) -> string
 *     The browser executable, as described above. Throws if none is found.
 *   Browser.launch({ executable, timeoutMs }) -> Promise<Browser>
 *     Starts one headless browser. Close it with browser.close().
 *   withBrowser(fn) -> Promise
 *     Launches a browser, awaits fn(browser) and closes the browser.
 *   browser.renderSvg({ file | svg, width, height, scale = 1, background, scheme = 'light' })
 *     -> Promise<Buffer>
 *     Shows the SVG file (or the SVG text `svg`) as an <img> of width x height CSS
 *     pixels and returns a PNG of (width * scale) x (height * scale) pixels.
 *     `background` is a CSS colour; without it the PNG keeps transparency.
 *     `scheme` is the emulated prefers-color-scheme. Throws a RenderError with the
 *     parser message (or the load error) if the SVG cannot be shown.
 *   browser.capturePage({ file, width, scheme = 'light', mobile = width < 768, height })
 *     -> Promise<{ png, height, problems }>
 *     Loads the page, waits for images and fonts and captures it full height.
 *     `height` is the viewport height (900, or 844 for mobile). `problems` lists
 *     { kind, url, detail } for non-local requests, failed resources, broken
 *     images, console errors and uncaught exceptions; `png` is null if the page
 *     could not be loaded.
 *   browser.close() -> Promise<void>
 *   svgSize(text) -> { width, height } | null
 *     The CSS size of an SVG document from its root width and height, falling back
 *     to the viewBox.
 *   renderPaths(paths, { root, cwd }) -> Promise<{ written, problems }>
 *     The CLI without printing: written output paths and problem lines, both
 *     relative to the root.
 *   RenderError
 */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_PATHS = ['brand', 'profile', 'docs'];
export const SCHEMES = ['light', 'dark'];
export const BACKGROUNDS = { light: '#ffffff', dark: '#0d1117' };
export const PAGE_WIDTHS = [1440, 390];
export const PREVIEW_SCALE = 2;
export const SHEET_SIZES = [16, 32, 48, 64, 128];
const SHEET_ENLARGED = [16, 32];
const SHEET_ENLARGE_FACTOR = 4;
const SHEET_WIDTH = 1280;
const EXCLUDED_DIRS = new Set(['.git', '.picard', 'temp', 'node_modules']);
const LOCAL_URL = /^(?:file|data|blob|about):/i;

const BROWSER_FLAGS = [
  '--headless',
  '--remote-debugging-port=0',
  '--force-prefers-reduced-motion',
  '--force-color-profile=srgb',
  '--hide-scrollbars',
  '--host-resolver-rules=MAP * ~NOTFOUND',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-extensions',
  '--disable-component-update',
  '--disable-background-networking',
  '--disable-sync',
  '--disable-default-apps',
  '--disable-breakpad',
  '--mute-audio',
];

export class RenderError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RenderError';
  }
}

// ---------------------------------------------------------------------------
// Browser discovery

export function findBrowser(env = process.env) {
  if (env.CHROME_PATH) {
    if (fs.existsSync(env.CHROME_PATH)) return env.CHROME_PATH;
    throw new Error(`CHROME_PATH is set to ${env.CHROME_PATH}, which does not exist`);
  }
  const candidates = [];
  if (process.platform === 'win32') {
    const programFiles = env.ProgramFiles || env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = env['ProgramFiles(x86)'] || env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';
    const localAppData = env.LOCALAPPDATA || env.LocalAppData;
    candidates.push(
      path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    );
    if (localAppData) candidates.push(path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    candidates.push(
      path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    );
  }
  for (const candidate of candidates) if (fs.existsSync(candidate)) return candidate;
  if (process.platform !== 'win32') {
    const dirs = (env.PATH || '').split(path.delimiter).filter(Boolean);
    for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']) {
      for (const dir of dirs) {
        const candidate = path.join(dir, name);
        try {
          fs.accessSync(candidate, fs.constants.X_OK);
          return candidate;
        } catch {
          // keep looking
        }
      }
    }
  }
  throw new Error('No Chrome or Edge found. Install one of them, or set CHROME_PATH to a Chromium-based browser.');
}

// ---------------------------------------------------------------------------
// DevTools protocol connection

class Connection {
  #ws;
  #nextId = 0;
  #pending = new Map();
  #handlers = new Set();

  static open(url, timeoutMs) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`no DevTools connection within ${timeoutMs} ms`));
      }, timeoutMs);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new Connection(ws));
      }, { once: true });
      ws.addEventListener('error', (event) => {
        clearTimeout(timer);
        reject(new Error(`cannot connect to DevTools: ${event.message ?? 'WebSocket error'}`));
      }, { once: true });
    });
  }

  constructor(ws) {
    this.#ws = ws;
    ws.addEventListener('message', (event) => this.#receive(event.data));
    ws.addEventListener('close', () => this.#fail(new Error('the browser closed the DevTools connection')));
  }

  #receive(data) {
    const message = JSON.parse(typeof data === 'string' ? data : Buffer.from(data).toString('utf8'));
    if (message.id !== undefined) {
      const call = this.#pending.get(message.id);
      if (!call) return;
      this.#pending.delete(message.id);
      clearTimeout(call.timer);
      if (message.error) call.reject(new Error(`${call.method}: ${message.error.message}${message.error.data ? ` (${message.error.data})` : ''}`));
      else call.resolve(message.result);
      return;
    }
    for (const handler of [...this.#handlers]) handler(message);
  }

  #fail(error) {
    for (const call of this.#pending.values()) {
      clearTimeout(call.timer);
      call.reject(new Error(`${call.method}: ${error.message}`));
    }
    this.#pending.clear();
  }

  send(method, params = {}, sessionId = undefined, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      if (this.#ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`${method}: the DevTools connection is closed`));
        return;
      }
      const id = ++this.#nextId;
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`${method}: no answer within ${timeoutMs} ms`));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer, method });
      this.#ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }

  on(handler) {
    this.#handlers.add(handler);
    return () => this.#handlers.delete(handler);
  }

  close() {
    try {
      this.#ws.close();
    } catch {
      // already closed
    }
  }
}

class Session {
  constructor(connection, sessionId, targetId) {
    this.connection = connection;
    this.sessionId = sessionId;
    this.targetId = targetId;
  }

  send(method, params = {}, timeoutMs = 30000) {
    return this.connection.send(method, params, this.sessionId, timeoutMs);
  }

  on(handler) {
    return this.connection.on((message) => {
      if (message.sessionId === this.sessionId) handler(message);
    });
  }

  waitFor(method, timeoutMs) {
    let off = () => {};
    let timer;
    const promise = new Promise((resolve, reject) => {
      off = this.on((message) => {
        if (message.method !== method) return;
        clearTimeout(timer);
        off();
        resolve(message.params);
      });
      timer = setTimeout(() => {
        off();
        reject(new Error(`no ${method} within ${timeoutMs} ms`));
      }, timeoutMs);
    });
    return { promise, cancel: () => { clearTimeout(timer); off(); } };
  }

  async navigate(url, timeoutMs = 30000) {
    const loaded = this.waitFor('Page.loadEventFired', timeoutMs);
    let result;
    try {
      result = await this.send('Page.navigate', { url }, timeoutMs);
    } catch (error) {
      loaded.cancel();
      throw error;
    }
    if (result.errorText) {
      loaded.cancel();
      return { error: result.errorText };
    }
    await loaded.promise;
    return {};
  }

  async evaluate(expression, timeoutMs = 30000) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    }, timeoutMs);
    if (exceptionDetails) throw new Error(`script failed: ${exceptionText(exceptionDetails)}`);
    return result.value;
  }
}

function exceptionText(details) {
  return (details.exception?.description ?? details.text ?? 'unknown exception').split('\n')[0];
}

function remoteObjectText(object) {
  if (object.value !== undefined) return typeof object.value === 'string' ? object.value : JSON.stringify(object.value);
  return object.description ?? object.type;
}

function emulatedMedia(scheme) {
  if (!SCHEMES.includes(scheme)) throw new TypeError(`scheme must be "light" or "dark", got ${scheme}`);
  return {
    media: 'screen',
    features: [
      { name: 'prefers-color-scheme', value: scheme },
      { name: 'prefers-reduced-motion', value: 'reduce' },
    ],
  };
}

// ---------------------------------------------------------------------------
// Browser

const STAGE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>render stage</title>
<style>
html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
img { display: block; }
</style>
<script>
window.showImage = async (src, width, height, background) => {
  document.documentElement.style.background = background;
  const image = new Image();
  image.alt = '';
  image.style.width = width + 'px';
  image.style.height = height + 'px';
  image.src = src;
  document.body.replaceChildren(image);
  try {
    await image.decode();
  } catch (error) {
    return String((error && error.message) || error);
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return 'ok';
};
</script>
</head>
<body></body>
</html>
`;

const PARSER_ERROR_SCRIPT = `(() => {
  const error = document.getElementsByTagNameNS('*', 'parsererror')[0];
  if (!error) return '';
  const detail = error.getElementsByTagNameNS('*', 'div')[0] || error;
  return detail.textContent.replace(/\\s+/g, ' ').trim();
})()`;

const SETTLE_PAGE_SCRIPT = `(async () => {
  const images = Array.from(document.images);
  for (const image of images) if (image.loading === 'lazy') image.loading = 'eager';
  await Promise.all(images.map((image) => image.decode().catch(() => {})));
  await document.fonts.ready;
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const broken = images
    .filter((image) => (image.currentSrc || image.getAttribute('src')) && image.complete && image.naturalWidth === 0)
    .map((image) => image.currentSrc || image.src);
  const root = document.documentElement;
  const height = Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0, Math.ceil(root.getBoundingClientRect().height));
  return { height, broken };
})()`;

function exited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child, timeoutMs) {
  if (exited(child)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  } catch (error) {
    process.stderr.write(`warning: could not remove ${dir}: ${error.message}\n`);
  }
}

async function waitForEndpoint(profileDir, child, state, timeoutMs) {
  const portFile = path.join(profileDir, 'DevToolsActivePort');
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (state.spawnError) throw state.spawnError;
    if (exited(child)) throw new Error(`the browser exited with code ${child.exitCode ?? child.signalCode}`);
    let lines = [];
    try {
      lines = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
    } catch {
      // not written yet
    }
    if (lines.length >= 2 && /^\d+$/.test(lines[0]) && lines[1].startsWith('/')) {
      return `ws://127.0.0.1:${lines[0]}${lines[1]}`;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`no DevTools endpoint within ${timeoutMs} ms`);
}

export class Browser {
  #child;
  #connection;
  #tempDir;
  #exitHook;
  #stage = null;
  #svgDir = null;
  #counter = 0;
  #closed = false;

  constructor(child, connection, tempDir, exitHook) {
    this.#child = child;
    this.#connection = connection;
    this.#tempDir = tempDir;
    this.#exitHook = exitHook;
  }

  static async launch({ executable = findBrowser(), timeoutMs = 30000 } = {}) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'id2-render-'));
    const profileDir = path.join(tempDir, 'profile');
    const state = { spawnError: null, stderr: '' };
    const child = spawn(executable, [...BROWSER_FLAGS, `--user-data-dir=${profileDir}`, 'about:blank'], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    child.once('error', (error) => { state.spawnError = error; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { state.stderr = (state.stderr + chunk).slice(-4000); });
    const exitHook = () => {
      if (!exited(child)) child.kill();
    };
    process.on('exit', exitHook);
    try {
      const endpoint = await waitForEndpoint(profileDir, child, state, timeoutMs);
      const connection = await Connection.open(endpoint, timeoutMs);
      return new Browser(child, connection, tempDir, exitHook);
    } catch (error) {
      exitHook();
      await waitForExit(child, 5000);
      process.off('exit', exitHook);
      removeDir(tempDir);
      const detail = state.stderr.trim() ? `\n${state.stderr.trim()}` : '';
      throw new Error(`cannot start ${executable}: ${error.message}${detail}`);
    }
  }

  /** A fresh directory inside the browser's temporary directory, removed by close(). */
  tempDir(name) {
    const dir = path.join(this.#tempDir, 'work', `${name}-${++this.#counter}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  async #openPage() {
    const { targetId } = await this.#connection.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await this.#connection.send('Target.attachToTarget', { targetId, flatten: true });
    const session = new Session(this.#connection, sessionId, targetId);
    session.stopDialogs = session.on(({ method }) => {
      if (method === 'Page.javascriptDialogOpening') {
        session.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
      }
    });
    await Promise.all([session.send('Page.enable'), session.send('Runtime.enable')]);
    return session;
  }

  async #closePage(session) {
    session.stopDialogs();
    await this.#connection.send('Target.closeTarget', { targetId: session.targetId }).catch(() => {});
  }

  async #stagePage() {
    if (this.#stage) return this.#stage;
    const stage = await this.#openPage();
    const file = path.join(this.tempDir('stage'), 'stage.html');
    fs.writeFileSync(file, STAGE_HTML);
    const { error } = await stage.navigate(pathToFileURL(file).href);
    if (error) throw new Error(`cannot load the render stage: ${error}`);
    await stage.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    this.#stage = stage;
    return stage;
  }

  async renderSvg({ file, svg, width, height, scale = 1, background = null, scheme = 'light' }) {
    if (!(width > 0 && height > 0)) throw new TypeError(`renderSvg: width and height must be positive, got ${width} x ${height}`);
    if (!(scale > 0)) throw new TypeError(`renderSvg: scale must be positive, got ${scale}`);
    if (svg !== undefined) {
      this.#svgDir ??= this.tempDir('svg');
      file = path.join(this.#svgDir, `${++this.#counter}.svg`);
      fs.writeFileSync(file, svg);
    }
    if (!file) throw new TypeError('renderSvg: give `file` or `svg`');
    const stage = await this.#stagePage();
    await stage.send('Emulation.setDeviceMetricsOverride', {
      width: Math.ceil(width),
      height: Math.ceil(height),
      deviceScaleFactor: scale,
      mobile: false,
    });
    await stage.send('Emulation.setEmulatedMedia', emulatedMedia(scheme));
    const src = `${pathToFileURL(file).href}?render=${++this.#counter}`;
    const outcome = await stage.evaluate(`window.showImage(${JSON.stringify(src)}, ${width}, ${height}, ${JSON.stringify(background ?? 'transparent')})`);
    if (outcome !== 'ok') throw new RenderError(await this.#diagnose(file, outcome));
    const shot = await stage.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: 0, y: 0, width, height, scale: 1 },
    }, 60000);
    return Buffer.from(shot.data, 'base64');
  }

  async #diagnose(file, decodeError) {
    if (!fs.existsSync(file)) return 'cannot load: file not found';
    const page = await this.#openPage();
    try {
      const { error } = await page.navigate(pathToFileURL(file).href);
      if (error) return `cannot load: ${error}`;
      const parserError = await page.evaluate(PARSER_ERROR_SCRIPT);
      if (parserError) return `XML parse error: ${parserError}`;
      return `cannot be shown as an image (${decodeError}); check the root element and its xmlns`;
    } finally {
      await this.#closePage(page);
    }
  }

  async capturePage({ file, width, scheme = 'light', mobile = width < 768, height = mobile ? 844 : 900 }) {
    const page = await this.#openPage();
    const problems = [];
    const seen = new Set();
    const add = (kind, url, detail) => {
      const key = `${kind}\n${url}\n${detail}`;
      if (seen.has(key)) return;
      seen.add(key);
      problems.push({ kind, url, detail });
    };
    const requests = new Map();
    const off = page.on(({ method, params }) => {
      if (method === 'Network.requestWillBeSent') {
        requests.set(params.requestId, params.request.url);
        if (!LOCAL_URL.test(params.request.url)) add('request', params.request.url, 'request that does not stay local');
      } else if (method === 'Network.loadingFailed') {
        const url = requests.get(params.requestId) ?? '';
        if (LOCAL_URL.test(url)) add('resource', url, params.blockedReason ? `blocked (${params.blockedReason})` : params.errorText);
      } else if (method === 'Runtime.consoleAPICalled') {
        if (params.type === 'error' || params.type === 'assert') add('console', '', params.args.map(remoteObjectText).join(' '));
      } else if (method === 'Runtime.exceptionThrown') {
        add('console', '', exceptionText(params.exceptionDetails));
      } else if (method === 'Log.entryAdded') {
        if (params.entry.level === 'error' && params.entry.source !== 'network') add('console', params.entry.url ?? '', params.entry.text);
      }
    });
    try {
      await Promise.all([page.send('Network.enable'), page.send('Log.enable')]);
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      if (mobile) await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await page.send('Emulation.setEmulatedMedia', emulatedMedia(scheme));
      const url = pathToFileURL(file).href;
      const { error } = await page.navigate(url, 60000);
      if (error) {
        add('page', url, error);
        return { png: null, height: 0, problems };
      }
      const settled = await page.evaluate(SETTLE_PAGE_SCRIPT, 60000);
      for (const image of settled.broken) {
        if (!problems.some((problem) => problem.url === image)) add('image', image, 'image failed to load or decode');
      }
      const shot = await page.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width, height: settled.height, scale: 1 },
        captureBeyondViewport: true,
      }, 60000);
      return { png: Buffer.from(shot.data, 'base64'), height: settled.height, problems };
    } finally {
      off();
      await this.#closePage(page);
    }
  }

  async close() {
    if (this.#closed) return;
    this.#closed = true;
    await this.#connection.send('Browser.close', {}, undefined, 5000).catch(() => {});
    this.#connection.close();
    if (!(await waitForExit(this.#child, 5000))) {
      this.#child.kill();
      await waitForExit(this.#child, 5000);
    }
    process.off('exit', this.#exitHook);
    removeDir(this.#tempDir);
  }
}

export async function withBrowser(fn, options) {
  const browser = await Browser.launch(options);
  try {
    return await fn(browser);
  } finally {
    await browser.close();
  }
}

// ---------------------------------------------------------------------------
// SVG size

export function svgSize(text) {
  const root = /<svg\b((?:[^>"']|"[^"]*"|'[^']*')*)>/.exec(text);
  if (!root) return null;
  const attribute = (name) => {
    const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(root[1]);
    return match ? (match[1] ?? match[2]).trim() : null;
  };
  const length = (value) => {
    const match = value === null ? null : /^(\d*\.?\d+(?:e[+-]?\d+)?)(?:px)?$/i.exec(value);
    return match ? Number(match[1]) : null;
  };
  let width = length(attribute('width'));
  let height = length(attribute('height'));
  if (width === null || height === null) {
    const box = (attribute('viewBox') ?? '').split(/[\s,]+/).filter(Boolean).map(Number);
    if (box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0) {
      if (width === null && height === null) {
        width = box[2];
        height = box[3];
      } else if (width === null) {
        width = (height * box[2]) / box[3];
      } else {
        height = (width * box[3]) / box[2];
      }
    }
  }
  return width > 0 && height > 0 ? { width, height } : null;
}

// ---------------------------------------------------------------------------
// CLI

function toPosix(relative) {
  return relative.split(path.sep).join('/');
}

function walkFiles(dir, skipDir) {
  const files = [];
  const visit = (current) => {
    const entries = fs.readdirSync(current, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || path.relative(skipDir, full) === '') continue;
        visit(full);
      } else if (entry.isFile()) {
        files.push(full);
      }
    }
  };
  visit(dir);
  return files;
}

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatNumber(value) {
  return String(Math.round(value * 100) / 100);
}

const SHEET_COLORS = {
  light: { text: '#1f2328', muted: '#59636e', border: '#d1d9e0' },
  dark: { text: '#f0f6fc', muted: '#9198a1', border: '#3d444d' },
};

async function renderSheet(browser, { title, items, scheme }) {
  const workDir = browser.tempDir(`sheet-${scheme}`);
  const colors = SHEET_COLORS[scheme];
  const blocks = [];
  for (const item of items) {
    const heading = `<h2>${escapeHtml(item.name)}`;
    if (!item.size || item.failed) {
      blocks.push(`<section class="item">${heading} <span class="meta">could not be rendered</span></h2></section>`);
      continue;
    }
    const { width, height } = item.size;
    const square = width === height;
    const scale = Math.min((square ? 200 : 1180) / width, 200 / height, 8);
    const shown = `<img class="main" src="${escapeHtml(pathToFileURL(item.file).href)}" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" alt="">`;
    let sizes = '';
    if (square) {
      const figures = [];
      const pngs = new Map();
      for (const size of SHEET_SIZES) {
        const png = await browser.renderSvg({ file: item.file, width: size, height: size, scale: 1, scheme });
        const pngFile = path.join(workDir, `${blocks.length}-${size}.png`);
        fs.writeFileSync(pngFile, png);
        pngs.set(size, pathToFileURL(pngFile).href);
        figures.push(`<figure><img class="pixels" src="${escapeHtml(pngs.get(size))}" width="${size}" height="${size}" alt=""><figcaption>${size}</figcaption></figure>`);
      }
      for (const size of SHEET_ENLARGED) {
        const shownSize = size * SHEET_ENLARGE_FACTOR;
        figures.push(`<figure><img class="pixels" src="${escapeHtml(pngs.get(size))}" width="${shownSize}" height="${shownSize}" alt=""><figcaption>${size} &times;${SHEET_ENLARGE_FACTOR}</figcaption></figure>`);
      }
      sizes = `<div class="sizes">${figures.join('')}</div>`;
    }
    const meta = `${formatNumber(width)} &times; ${formatNumber(height)} &middot; shown at ${formatNumber(scale * 100)}%`;
    blocks.push(`<section class="item">${heading} <span class="meta">${meta}</span></h2><div class="body">${shown}${sizes}</div></section>`);
  }
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: ${scheme}; }
html { background: ${BACKGROUNDS[scheme]}; color: ${colors.text}; }
body { margin: 0; padding: 32px; font: 13px/1.45 ui-monospace, "Cascadia Mono", Consolas, monospace; }
h1 { margin: 0 0 24px; font-size: 15px; font-weight: 600; }
h2 { margin: 0 0 14px; font-size: 13px; font-weight: 600; }
.meta, figcaption, h1 span { color: ${colors.muted}; font-weight: 400; }
.items { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 20px; }
.item { box-sizing: border-box; max-width: 100%; padding: 16px; border: 1px solid ${colors.border}; border-radius: 6px; }
.body { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 32px; }
.main { display: block; }
.sizes { display: flex; align-items: flex-end; gap: 18px; }
figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 6px; }
.pixels { display: block; image-rendering: pixelated; }
</style>
</head>
<body>
<h1>${escapeHtml(title)} <span>&middot; ${scheme} on ${BACKGROUNDS[scheme]} &middot; ${items.length} SVG ${items.length === 1 ? 'file' : 'files'}</span></h1>
<div class="items">
${blocks.join('\n')}
</div>
</body>
</html>
`;
  const sheetFile = path.join(workDir, 'sheet.html');
  fs.writeFileSync(sheetFile, html);
  const { png } = await browser.capturePage({ file: sheetFile, width: SHEET_WIDTH, scheme, mobile: false });
  if (!png) throw new Error(`cannot capture the contact sheet ${title}`);
  return png;
}

function describeUrl(url, root) {
  if (!/^file:/i.test(url)) return url;
  try {
    const file = fileURLToPath(url.replace(/[?#].*$/, ''));
    const relative = path.relative(root, file);
    return relative.startsWith('..') || path.isAbsolute(relative) ? file : toPosix(relative);
  } catch {
    return url;
  }
}

function describePageProblem({ kind, url, detail }, root) {
  switch (kind) {
    case 'request': return `request that does not stay local: ${url}`;
    case 'resource': return `failed to load ${describeUrl(url, root)}: ${detail}`;
    case 'image': return `image failed to load or decode: ${describeUrl(url, root)}`;
    case 'page': return `cannot load the page: ${detail}`;
    default: return `console error: ${detail}`;
  }
}

export async function renderPaths(args, { root = REPO_ROOT, cwd = process.cwd() } = {}) {
  root = path.resolve(root);
  const previewRoot = path.join(root, 'temp', 'preview');
  const written = [];
  const problems = [];
  const svgs = new Map();
  const pages = new Map();
  const sheets = [];
  const clear = [];

  const targets = [];
  if (args.length === 0) {
    for (const name of DEFAULT_PATHS) {
      const full = path.join(root, name);
      if (fs.existsSync(full)) targets.push(full);
    }
  } else {
    for (const arg of args) {
      const full = path.resolve(cwd, arg);
      if (fs.existsSync(full)) targets.push(full);
      else problems.push(`${arg}: no such file or directory`);
    }
  }

  const relativeTo = (full) => toPosix(path.relative(root, full));
  for (const full of targets) {
    const rel = relativeTo(full);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
      problems.push(`${full}: outside the root ${root}`);
      continue;
    }
    if (fs.statSync(full).isDirectory()) {
      clear.push(path.join(previewRoot, rel));
      const inDir = [];
      for (const file of walkFiles(full, previewRoot)) {
        const fileRel = relativeTo(file);
        if (/\.svg$/i.test(file)) {
          svgs.set(fileRel, file);
          inDir.push({ rel: fileRel, file, name: rel ? fileRel.slice(rel.length + 1) : fileRel });
        } else if (/\.html$/i.test(file)) {
          pages.set(fileRel, file);
        }
      }
      if (inDir.length > 0) sheets.push({ rel, items: inDir });
    } else if (/\.svg$/i.test(full)) {
      svgs.set(rel, full);
    } else if (/\.html$/i.test(full)) {
      pages.set(rel, full);
    } else {
      problems.push(`${rel}: not an .svg or .html file`);
    }
  }

  for (const dir of clear) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  if (svgs.size === 0 && pages.size === 0) return { written, problems };

  const write = (file, png) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, png);
    written.push(relativeTo(file));
  };
  const outputBase = (rel) => path.join(previewRoot, rel.replace(/\.(svg|html)$/i, ''));
  const byPath = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);

  await withBrowser(async (browser) => {
    const results = new Map();
    for (const [rel, file] of [...svgs].sort(byPath)) {
      const size = svgSize(fs.readFileSync(file, 'utf8'));
      if (!size) {
        problems.push(`${rel}: cannot determine the size from width, height or viewBox`);
        results.set(rel, { size: null, failed: true });
        continue;
      }
      results.set(rel, { size, failed: false });
      for (const scheme of SCHEMES) {
        try {
          const png = await browser.renderSvg({
            file,
            width: size.width,
            height: size.height,
            scale: PREVIEW_SCALE,
            background: BACKGROUNDS[scheme],
            scheme,
          });
          write(`${outputBase(rel)}.${scheme}.png`, png);
        } catch (error) {
          if (!(error instanceof RenderError)) throw error;
          problems.push(`${rel}: ${error.message}`);
          results.get(rel).failed = true;
          break;
        }
      }
    }

    for (const [rel, file] of [...pages].sort(byPath)) {
      const found = new Map();
      for (const width of PAGE_WIDTHS) {
        for (const scheme of SCHEMES) {
          const capture = await browser.capturePage({ file, width, scheme });
          if (capture.png) write(`${outputBase(rel)}.${width}.${scheme}.png`, capture.png);
          for (const problem of capture.problems) {
            const message = describePageProblem(problem, root);
            if (!found.has(message)) found.set(message, []);
            found.get(message).push(`${width} ${scheme}`);
          }
        }
      }
      const total = PAGE_WIDTHS.length * SCHEMES.length;
      for (const [message, where] of found) {
        problems.push(`${rel}: ${message}${where.length < total ? ` (${where.join(', ')})` : ''}`);
      }
    }

    for (const sheet of sheets) {
      const items = sheet.items.map((item) => ({ ...item, ...results.get(item.rel) }));
      for (const scheme of SCHEMES) {
        const png = await renderSheet(browser, { title: `${sheet.rel || '.'}/`, items, scheme });
        write(path.join(previewRoot, sheet.rel, `_sheet.${scheme}.png`), png);
      }
    }
  });

  return { written, problems };
}

const USAGE = `Usage: node tools/render.mjs [--root <dir>] [path ...]

Renders SVGs and HTML pages below the paths (default: brand profile docs) with
headless Chrome or Edge into <root>/temp/preview/. See the header of this file.`;

async function main() {
  const { values, positionals } = parseArgs({
    options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
    allowPositionals: true,
  });
  if (values.help) {
    console.log(USAGE);
    return 0;
  }
  process.once('SIGINT', () => process.exit(130));
  const root = values.root ? path.resolve(values.root) : REPO_ROOT;
  const { written, problems } = await renderPaths(positionals, { root });
  for (const file of written) console.log(file);
  for (const problem of problems) console.error(problem);
  const summary = `${written.length} ${written.length === 1 ? 'file' : 'files'} written below temp/preview`;
  console.log(problems.length > 0 ? `${summary}; ${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}` : summary);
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
