// Extension: open a page in a muted tab of a separate minimized window and return
// the finished HTML, so schema added by JavaScript is seen.
import { readWhenSettled } from './lib/settle.js';

// 2–5 pages at once, depending on the computer.
const MAX_TABS = Math.max(2, Math.min(5, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
const IDLE_CLOSE_MS = 4000;
let windowId = null;
let opening = null;
let active = 0;
let idleTimer = null;
const waiting = [];

async function acquire() {
  if (active < MAX_TABS) active++; else await new Promise((r) => waiting.push(r));
  clearTimeout(idleTimer);
}
function release() {
  const next = waiting.shift();
  if (next) { next(); return; }
  active--;
  if (!active) idleTimer = setTimeout(closeWindow, IDLE_CLOSE_MS);
}
// act-visible.js has to be there before the page's own scripts, so it is registered
// for the scanned hosts and removed again when the scan's window closes.
const SCRIPT_ID = 'act-visible';
const hosts = new Set();
let registering = Promise.resolve();
const dropScript = () => chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
dropScript();
function prepareHost(url) {
  const h = new URL(url).hostname.replace(/^www\./, '');
  if (!hosts.has(h)) {
    hosts.add(h);
    registering = registering.then(async () => {
      await dropScript();
      const matches = [...hosts].flatMap((x) => [`*://${x}/*`, ...(/^[\d.]+$|^localhost$/.test(x) ? [] : [`*://www.${x}/*`])]);
      await chrome.scripting.registerContentScripts([{ id: SCRIPT_ID, js: ['act-visible.js'], matches, runAt: 'document_start', world: 'MAIN', persistAcrossSessions: false }]);
    }).catch(() => {}); // without it most pages still work
  }
  return registering;
}

function closeWindow() {
  hosts.clear(); dropScript();
  const id = windowId;
  windowId = null;
  if (id != null) chrome.windows.remove(id).catch(() => {});
}
async function getWindow() {
  if (windowId != null) {
    try { await chrome.windows.get(windowId); return windowId; } catch { windowId = null; } // the user closed it
  }
  opening ||= chrome.windows.create({ url: 'about:blank', focused: false, state: 'minimized' })
    .then((w) => { windowId = w.id; return w.id; }).finally(() => { opening = null; });
  return opening;
}
addEventListener('pagehide', closeWindow);

const withTimeout = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('Timed out opening the page')), ms); })]).finally(() => clearTimeout(t));
};

export async function renderUrl(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs are allowed');
  await acquire();
  let tab;
  try {
    await prepareHost(url);
    tab = await chrome.tabs.create({ windowId: await getWindow(), url, active: false });
    chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
    return await withTimeout((async () => {
      // Wait until the tab has left about:blank, then hand over to the page.
      for (;;) {
        const t = await chrome.tabs.get(tab.id);
        if (/^https?:/.test(t.url || '')) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const target = { tabId: tab.id };
      for (let tries = 0; ; tries++) {
        try {
          const [r] = await chrome.scripting.executeScript({ target, injectImmediately: true, func: readWhenSettled, args: [14000] });
          if (r?.result?.html) return r.result;
          throw new Error('The page was empty');
        } catch (e) {
          // The page moved on while we were reading it (JavaScript redirect): read the new one.
          if (tries >= 3) throw e;
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    })(), 25000);
  } finally {
    if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
    release();
  }
}
