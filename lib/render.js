// Web version: open pages in the locally installed Chrome (headless) and return
// the finished HTML, so schema added by JavaScript is seen. One browser is shared,
// each page gets its own cookie jar, and it closes itself when idle.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readWhenSettled } from './settle.js';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  '/usr/bin/brave-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
export const chromePath = () => CANDIDATES.find((p) => p && fs.existsSync(p)) || null;

const MAX = Number(process.env.RENDER_CONCURRENCY || 4);
const IDLE_MS = 15000;
let active = 0;
const waiting = [];
const acquire = () => (active < MAX ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

let browser = null;
let idle = null;

function launch() {
  const bin = chromePath();
  if (!bin) throw new Error('No Chrome, Edge or Chromium found (set CHROME_PATH)');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-studio-'));
  // DevTools protocol over pipes 3 and 4: no open port.
  const child = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-extensions',
    '--remote-debugging-pipe', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const pending = new Map();
  const listeners = new Set();
  let id = 0; let buf = '';
  const b = { child, closed: false };
  b.send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    if (b.closed) { reject(new Error('The browser closed')); return; }
    pending.set(++id, { resolve, reject });
    child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
  b.on = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data', (d) => {
    buf += d;
    const parts = buf.split('\0'); buf = parts.pop();
    for (const p of parts) {
      const m = JSON.parse(p);
      if (!m.id) { listeners.forEach((fn) => fn(m)); continue; }
      const w = pending.get(m.id); pending.delete(m.id);
      if (m.error) w?.reject(new Error(m.error.message)); else w?.resolve(m.result);
    }
  });
  const gone = () => {
    if (b.closed) return;
    b.closed = true;
    if (browser === b) browser = null;
    for (const w of pending.values()) w.reject(new Error('The browser closed'));
    fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }, () => {});
  };
  child.on('error', gone); child.on('close', gone);
  child.stdio[3].on('error', () => {}); child.stdio[4].on('error', () => {});
  return b;
}

async function open(url, timeout) {
  browser ||= launch();
  const b = browser;
  const { browserContextId } = await b.send('Target.createBrowserContext', { disposeOnDetach: true });
  let off = () => {}; let timer;
  try {
    const { targetId } = await b.send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await b.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => b.send(method, params, sessionId);
    // An alert() would otherwise freeze the page until someone clicks it.
    off = b.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.javascriptDialogOpening') page('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); });
    await page('Page.enable');
    const work = (async () => {
      const nav = await page('Page.navigate', { url });
      if (nav.errorText) throw new Error(nav.errorText);
      for (let tries = 0; ; tries++) {
        try {
          const r = await page('Runtime.evaluate', { expression: `(${readWhenSettled})(14000)`, awaitPromise: true, returnByValue: true });
          if (r.result?.value?.html && /^http/.test(r.result.value.url)) return r.result.value;
          throw new Error(r.exceptionDetails?.text || 'The page was empty');
        } catch (e) {
          // The page moved on while we were reading it (JavaScript redirect): read the new one.
          if (tries >= 3 || b.closed) throw e;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    })();
    work.catch(() => {});
    return await Promise.race([work, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('Timed out opening the page')), timeout); })]);
  } finally {
    clearTimeout(timer); off();
    b.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  }
}

export function closeBrowser() { browser?.child.kill(); }
process.on('exit', closeBrowser);

/** @returns {Promise<{html: string, url: string}>} */
export async function renderUrl(url, { timeout = 25000 } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs are allowed');
  await acquire();
  clearTimeout(idle);
  try { return await open(url, timeout); } finally {
    release();
    if (!active) { idle = setTimeout(closeBrowser, IDLE_MS); idle.unref?.(); }
  }
}
