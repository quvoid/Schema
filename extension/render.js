// Extension: open a page in a muted tab of a separate minimized window and return
// the finished HTML, so schema added by JavaScript is seen.
const MAX_TABS = 3;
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
function closeWindow() {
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

// Runs in the page: wait until its JSON-LD stops changing, then return the HTML.
async function readWhenSettled(maxMs) {
  const size = () => [...document.querySelectorAll('script[type="application/ld+json" i]')].reduce((n, s) => n + 1 + s.textContent.length, 0);
  const start = Date.now();
  let last = size(); let since = Date.now();
  while (Date.now() - start < maxMs) {
    await new Promise((r) => setTimeout(r, 500));
    const now = size();
    if (now !== last) { last = now; since = Date.now(); }
    // Found some: 2s of quiet is enough. None yet: give scripts 6s before giving up.
    if (document.readyState === 'complete' && Date.now() - since >= (last ? 2000 : 6000)) break;
  }
  return document.documentElement.outerHTML;
}

const withTimeout = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error('Timed out opening the page')), ms); })]).finally(() => clearTimeout(t));
};

export async function renderUrl(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs are allowed');
  await acquire();
  let tab;
  try {
    tab = await chrome.tabs.create({ windowId: await getWindow(), url, active: false });
    chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
    return await withTimeout((async () => {
      // Wait until the tab has left about:blank, then hand over to the page.
      for (;;) {
        const t = await chrome.tabs.get(tab.id);
        if (/^https?:/.test(t.url || '')) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      const [r] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readWhenSettled, args: [14000] });
      return r?.result || null;
    })(), 25000);
  } finally {
    if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
    release();
  }
}
