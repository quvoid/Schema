// Server-side wrappers: fetch a URL, then run the pure analysis.
import { fetchUrl } from './http.js';
import { analyzeHtml, validateHtml } from './analyze.js';
import { extractBlocks } from './structured.js';
import { resolveHtml } from './jsSchema.js';

const norm = (u) => { let t = String(u || '').trim(); if (!t) throw new Error('Enter a URL'); return /^https?:\/\//i.test(t) ? t : 'https://' + t; };
const blocked = (s) => (s === 202 || s === 403 || s === 429 ? ': the site is blocking automated fetches. Use the browser extension instead.' : '');

export async function analyzeUrl(rawUrl) {
  const res = await fetchUrl(norm(rawUrl));
  if (!res.ok || res.status === 202) throw new Error(`The page returned HTTP ${res.status}${blocked(res.status)}`);
  if (res.contentType && !/html|xhtml/i.test(res.contentType)) throw new Error(`Not an HTML page (${res.contentType.split(';')[0]})`);
  const origin = new URL(res.url).origin;
  let home = null;
  if (new URL(res.url).pathname.replace(/\/$/, '') !== '') {
    try { const h = await fetchUrl(origin + '/'); if (h.ok) home = h; } catch { /* ignore */ }
  }
  const { html } = await resolveHtml(res.text, res.url);
  const homeHtml = home && (await resolveHtml(home.text, home.url)).html;
  return analyzeHtml(html, res.url, homeHtml, home?.url);
}

export async function validateUrl(rawUrl) {
  const res = await fetchUrl(norm(rawUrl));
  const { html } = res.ok && res.status !== 202 ? await resolveHtml(res.text, res.url) : { html: res.text };
  const r = validateHtml(html, res.url, res.status);
  if ((!res.ok || res.status === 202) && !extractBlocks(html || '').length) r.notice = `The site answered HTTP ${res.status}${blocked(res.status)}`;
  return r;
}
