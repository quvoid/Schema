// Local backend for the extension. Implements the same routes the web app's
// server provides, so the shared UI (tools.js, app.js) runs unchanged.
import { initVocab, validateBlocks } from './lib/vocabCore.js';
import { blocksFromSnippet } from './lib/structured.js';
import { analyzeHtml, validateHtml } from './lib/analyze.js';
import { createJob, getJob, snapshot, overrideType, setPublished, checkWayback, generateFor, resultsCsv, cancelJob } from './lib/jobs.js';
import { PAGE_TYPES, SCHEMA_NOTES } from './lib/schemaTypes.js';
import { fetchUrl } from './lib/http.js';
import { getSettings } from './settings.js';
import { setRenderer, resolveHtml } from './lib/jsSchema.js';
import { renderUrl } from './render.js';

setRenderer(renderUrl, { real: true });

let ready = null;
export function loadVocab() {
  ready ||= fetch(chrome.runtime.getURL('vocab.json')).then((r) => r.json()).then(initVocab);
  return ready;
}

export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab && /^https?:/.test(tab.url || '') ? tab : null;
}

/** Rendered HTML of a tab (sees JS-injected markup), plus its homepage. */
async function readTab(tab) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: async () => {
      let home = null;
      if (location.pathname.replace(/\/$/, '') !== '') {
        try { const r = await fetch(location.origin + '/', { credentials: 'same-origin' }); if (r.ok) home = { html: await r.text(), url: r.url }; } catch { /* ignore */ }
      }
      return { html: document.documentElement.outerHTML, url: location.href, home, status: 200 };
    },
  });
  return result;
}

async function readUrl(url) {
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const res = await fetchUrl(url);
  let home = null;
  const u = new URL(res.url);
  if (u.pathname.replace(/\/$/, '') !== '') { try { const h = await fetchUrl(u.origin + '/'); if (h.ok) home = { html: h.text, url: h.url }; } catch { /* ignore */ } }
  const { html } = res.ok ? await resolveHtml(res.text, res.url, { render: (await getSettings()).renderJs }) : { html: res.text };
  return { html, url: res.url, status: res.status, home };
}

/** Use the live tab when the URL is the tab's own (or empty); otherwise fetch. */
async function readPage(url) {
  const tab = await activeTab();
  const same = tab && (!url || url.replace(/#.*$/, '') === tab.url.replace(/#.*$/, ''));
  if (same) {
    try { return await readTab(tab); } catch (e) { if (!url) throw new Error(`Can't read this tab: ${e.message}`); }
  }
  if (!url) throw new Error('Open a normal web page (http/https) first, or paste a URL.');
  return readUrl(url);
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

export async function backend(path, body = {}, method = 'POST') {
  await loadVocab();
  const [p, qs] = path.split('?');
  if (p === '/api/validate') {
    if (body.code != null && String(body.code).trim()) return validateBlocks(blocksFromSnippet(body.code));
    const pg = await readPage(body.url);
    const r = validateHtml(pg.html, pg.url, pg.status || 200);
    if (pg.status >= 400 && !r.items.length) r.notice = `The page returned HTTP ${pg.status}.`;
    return r;
  }
  if (p === '/api/analyze') {
    const pg = await readPage(body.url);
    if (pg.status >= 400) throw new Error(`The page returned HTTP ${pg.status}`);
    return analyzeHtml(pg.html, pg.url, pg.home?.html, pg.home?.url);
  }
  if (p === '/api/meta') return { pageTypes: PAGE_TYPES, schemaNotes: SCHEMA_NOTES };
  if (p === '/api/jobs' && method === 'POST') {
    const s = await getSettings();
    const job = await createJob({ concurrency: s.concurrency, delayMs: s.delayMs, respectRobots: s.respectRobots, renderJs: s.renderJs, ...body });
    return { id: job.id };
  }
  const m = /^\/api\/jobs\/([\w-]+)(\/[\w-]+)?$/.exec(p);
  if (m) {
    const job = getJob(m[1]);
    if (!job) throw new Error('Scan not found (it may have expired)');
    const action = m[2] || '';
    if (!action) return snapshot(job, Number(new URLSearchParams(qs).get('since')) || 0);
    if (action === '/cancel') { cancelJob(job); return { ok: true }; }
    if (action === '/type') return { result: overrideType(job, body.url, body.pageType) };
    if (action === '/date') return { result: setPublished(job, body.url, body.date) };
    if (action === '/wayback') return { results: await checkWayback(job, body.urls) };
    if (action === '/generate') return { items: await generateFor(job, body.urls, { details: body.details }) };
    if (action === '/export') {
      const name = `schema-audit-${(job.discovery?.origin || 'urls').replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}.csv`;
      download(name, '﻿' + resultsCsv(job), 'text/csv');
      return { ok: true };
    }
  }
  throw new Error(`Unsupported: ${method} ${p}`);
}

export function installBackend() {
  globalThis.schemaBackend = (path, body) => backend(path, body, 'POST');
  globalThis.schemaBackendFull = backend;
}
