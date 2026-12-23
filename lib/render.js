// Web version: open a page in the locally installed Chrome (headless) and return
// the finished HTML, so schema added by JavaScript is seen.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium',
  '/usr/bin/brave-browser', '/usr/bin/microsoft-edge',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
];
export const chromePath = () => CANDIDATES.find((p) => p && fs.existsSync(p)) || null;

const MAX = Number(process.env.RENDER_CONCURRENCY || 3);
let active = 0;
const waiting = [];
const acquire = () => (active < MAX ? (active++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
const release = () => { const next = waiting.shift(); if (next) next(); else active--; };

function dump(bin, url, timeout) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-studio-'));
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio', '--disable-extensions',
      `--user-data-dir=${profile}`, '--virtual-time-budget=8000', '--dump-dom', url], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Timed out opening the page')); }, timeout);
    child.stdout.on('data', (c) => chunks.push(c));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', () => {
      clearTimeout(timer);
      const html = Buffer.concat(chunks).toString('utf8');
      if (html.length > 200) resolve(html); else reject(new Error('The browser returned an empty page'));
    });
  }).finally(() => fs.rm(profile, { recursive: true, force: true, maxRetries: 3 }, () => {}));
}

export async function renderUrl(url, { timeout = 30000 } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs are allowed');
  const bin = chromePath();
  if (!bin) throw new Error('No Chrome, Edge or Chromium found (set CHROME_PATH)');
  await acquire();
  try { return await dump(bin, url, timeout); } finally { release(); }
}
