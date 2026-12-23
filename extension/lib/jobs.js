import { fetchUrl, pool } from './http.js';
import { discoverUrls, urlsFromText, normalizeInputUrl, googleSheetCsvUrl } from './sitemap.js';
import { extractPage, siteProfile } from './extract.js';
import { classify } from './classify.js';
import { PAGE_TYPES, recommendFor, satisfied } from './schemaTypes.js';
import { generateSchema, scriptTag } from './generate.js';
import { parseRobots } from './robots.js';
import { resolveHtml } from './jsSchema.js';
import { reviewFlags, contentMismatches, duplicateTypes } from './review.js';

const jobs = new Map();
const JOB_TTL_MS = 6 * 60 * 60 * 1000;
const ENV = globalThis.process?.env || {};
const MAX_URLS = Number(ENV.MAX_URLS || 5000);
const CONCURRENCY = Number(ENV.CONCURRENCY || 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function getJob(id) { return jobs.get(id); }

export async function createJob(input) {
  const max = Math.max(1, Math.min(MAX_URLS, Number(input.maxUrls) || 200));
  const job = {
    id: globalThis.crypto.randomUUID(),
    settings: {
      concurrency: Math.max(1, Math.min(10, Number(input.concurrency) || CONCURRENCY)),
      delayMs: Math.max(0, Math.min(10000, Number(input.delayMs) || 0)),
      respectRobots: input.respectRobots !== false,
      renderJs: input.renderJs !== false,
    },
    robots: new Map(),
    createdAt: Date.now(),
    input: { mode: input.mode, domain: input.domain || null, sheetUrl: input.sheetUrl || null },
    max,
    phase: 'queued',
    message: 'Queued',
    total: 0,
    done: 0,
    results: [],
    byUrl: new Map(),
    pages: new Map(),
    sites: new Map(),
    discovery: null,
    error: null,
    cancelled: false,
  };

  // Validate synchronously-ish so the client gets immediate errors.
  if (input.mode === 'domain') {
    if (!normalizeInputUrl(input.domain)) throw new Error('Enter a valid domain, e.g. example.com');
  } else if (input.mode === 'sheet') {
    if (!googleSheetCsvUrl(input.sheetUrl)) throw new Error('That does not look like a Google Sheets link');
  } else if (input.mode === 'urls') {
    job.inputUrls = urlsFromText(Array.isArray(input.urls) ? input.urls.join('\n') : input.urls || '');
    if (!job.inputUrls.length) throw new Error('No valid URLs found in the input');
  } else {
    throw new Error('Unknown mode');
  }

  jobs.set(job.id, job);
  gc();
  run(job).catch((e) => { job.phase = 'failed'; job.error = e.message; job.message = e.message; });
  return job;
}

export function cancelJob(job) { job.cancelled = true; }

function gc() {
  const now = Date.now();
  for (const [id, j] of jobs) if (now - j.createdAt > JOB_TTL_MS) jobs.delete(id);
}

async function run(job) {
  job.phase = 'discovering';
  let urls;
  if (job.input.mode === 'domain') {
    const d = await discoverUrls(job.input.domain, { max: job.max, log: (m) => { job.message = m; } });
    urls = d.urls;
    job.discovery = d.info;
  } else if (job.input.mode === 'sheet') {
    job.message = 'Downloading Google Sheet…';
    const res = await fetchUrl(googleSheetCsvUrl(job.input.sheetUrl), { accept: 'text/csv,*/*' });
    if (!res.ok || /<html/i.test(res.text.slice(0, 500))) throw new Error('Could not read the sheet. Share it as "Anyone with the link can view".');
    urls = urlsFromText(res.text);
    if (!urls.length) throw new Error('No URLs found in the sheet');
    job.discovery = { source: 'sheet', totalFound: urls.length };
  } else {
    urls = job.inputUrls;
    job.discovery = { source: 'list', totalFound: urls.length };
  }
  if (urls.length > job.max) { job.discovery.truncated = true; urls = urls.slice(0, job.max); }
  job.discovery.scanned = urls.length;
  job.total = urls.length;
  job.phase = 'scanning';
  job.message = `Scanning ${urls.length} URLs…`;

  await pool(urls, job.settings.concurrency, async (url) => {
    const r = await scanUrl(job, url);
    if (job.settings.delayMs) await sleep(job.settings.delayMs);
    job.results.push(r);
    job.byUrl.set(r.url, r);
    job.done++;
    job.message = `Scanned ${job.done} of ${job.total}`;
  }, () => job.cancelled);

  job.phase = job.cancelled ? 'cancelled' : 'done';
  job.message = job.cancelled ? `Stopped after ${job.done} URLs` : `Finished: ${job.done} URLs scanned`;
  job.finishedAt = Date.now();
}

function getSite(job, origin) {
  if (!job.sites.has(origin)) {
    const p = (async () => {
      try {
        const res = await fetchUrl(origin + '/');
        return siteProfile(res.ok ? extractPage(res.text, res.url) : null, origin);
      } catch { return siteProfile(null, origin); }
    })();
    job.sites.set(origin, p);
  }
  return job.sites.get(origin);
}

function getRobots(job, origin) {
  if (!job.robots.has(origin)) {
    job.robots.set(origin, fetchUrl(origin + '/robots.txt', { accept: 'text/plain,*/*', timeout: 10000 })
      .then((r) => parseRobots(r.ok && !/<html/i.test(r.text.slice(0, 300)) ? r.text : ''))
      .catch(() => parseRobots('')));
  }
  return job.robots.get(origin);
}

async function scanUrl(job, url) {
  const base = { url, finalUrl: url, httpStatus: null, status: 'error' };
  try {
    if (job.settings.respectRobots) {
      const rb = await getRobots(job, new URL(url).origin);
      if (!rb.allowed(url)) return { ...base, error: 'Skipped: disallowed by robots.txt' };
      if (rb.crawlDelay) await sleep(Math.min(10, rb.crawlDelay) * 1000 / job.settings.concurrency); // honour Crawl-delay across workers
    }
    const res = await fetchUrl(url);
    base.finalUrl = res.url;
    base.httpStatus = res.status;
    if (!res.ok) return { ...base, error: `HTTP ${res.status}` };
    if (res.contentType && !/html|xhtml/i.test(res.contentType)) return { ...base, error: `Not an HTML page (${res.contentType.split(';')[0]})` };
    // Schema added by JavaScript isn't in the raw HTML: check in a browser before saying there is none.
    const seen = await resolveHtml(res.text, res.url, { render: job.settings.renderJs });
    const page = extractPage(seen.html, res.url);
    await getSite(job, page.origin);
    job.pages.set(url, page);
    const cls = classify(page, res.url);
    return evaluate({
      ...base,
      title: page.title,
      redirected: res.url !== url,
      canonical: page.canonical,
      canonicalMismatch: !!page.canonical && page.canonical.replace(/\/$/, '') !== res.url.replace(/\/$/, ''),
      noindex: page.noindex,
      detectedType: cls.type,
      confidence: cls.confidence,
      reasons: cls.reasons,
      alternatives: cls.alternatives,
      existingTypes: page.schema.types,
      topTypes: page.schema.topTypes,
      sources: page.schema.sources,
      schemaVia: seen.via,
      issues: page.schema.issues,
      faqCount: page.faqs.length,
      videoCount: page.videos.length,
    }, page, cls.type);
  } catch (e) {
    return { ...base, error: e.message };
  }
}

function evaluate(result, page, pageType) {
  const rec = recommendFor(pageType, page);
  const found = result.existingTypes || [];
  const missing = rec.required.filter((t) => !satisfied(t, found));
  const missingRecommended = rec.recommended.filter((t) => !satisfied(t, found));
  const errors = (result.issues || []).filter((i) => i.severity === 'error').length;
  const out = {
    ...result,
    pageType,
    pageTypeLabel: PAGE_TYPES[pageType].label,
    required: rec.required,
    recommended: rec.recommended,
    present: rec.required.filter((t) => satisfied(t, found)),
    missing,
    missingRecommended,
    errorCount: errors,
    warningCount: (result.issues || []).length - errors,
    status: found.length === 0 ? 'none' : missing.length ? 'partial' : 'complete',
  };
  out.review = reviewFlags(out, page);
  return out;
}

export function overrideType(job, url, pageType) {
  if (!PAGE_TYPES[pageType]) throw new Error('Unknown page type');
  const r = job.byUrl.get(url);
  const page = job.pages.get(url);
  if (!r || !page) throw new Error('URL not found in this scan (or it failed to load)');
  const updated = evaluate({ ...r, overridden: pageType !== r.detectedType }, page, pageType);
  const idx = job.results.indexOf(r);
  job.results[idx] = updated;
  job.byUrl.set(url, updated);
  return updated;
}

export function summarize(job) {
  const s = {
    total: job.total, scanned: job.results.length, errors: 0, withSchema: 0, withoutSchema: 0,
    complete: 0, partial: 0, invalid: 0, review: 0, noindex: 0, byPageType: {}, bySchema: {}, existingTypeCounts: {},
  };
  for (const r of job.results) {
    if (r.status === 'error') { s.errors++; continue; }
    if (r.status === 'none') s.withoutSchema++; else s.withSchema++;
    if (r.status === 'complete') s.complete++;
    if (r.status === 'partial') s.partial++;
    if (r.errorCount) s.invalid++;
    if (r.review?.length) s.review++;
    if (r.noindex) s.noindex++;
    const pt = (s.byPageType[r.pageType] ||= { label: r.pageTypeLabel, count: 0, withSchema: 0, needsWork: 0, required: r.required });
    pt.count++;
    if (r.status !== 'none') pt.withSchema++;
    if (r.missing.length) pt.needsWork++;
    for (const t of r.required) {
      const b = (s.bySchema[t] ||= { needed: 0, present: 0, missing: 0, optional: 0 });
      b.needed++;
      if (r.missing.includes(t)) b.missing++; else b.present++;
    }
    for (const t of r.recommended) (s.bySchema[t] ||= { needed: 0, present: 0, missing: 0, optional: 0 }).optional++;
    for (const t of r.topTypes || []) s.existingTypeCounts[t] = (s.existingTypeCounts[t] || 0) + 1;
  }
  return s;
}

export function snapshot(job, since = 0) {
  return {
    id: job.id,
    phase: job.phase,
    message: job.message,
    error: job.error,
    total: job.total,
    done: job.done,
    discovery: job.discovery,
    input: job.input,
    resultCount: job.results.length,
    results: job.results.slice(since),
    summary: summarize(job),
  };
}

export async function generateFor(job, urls) {
  const targets = urls?.length ? urls : job.results.map((r) => r.url);
  const single = targets.length === 1;
  const out = [];
  for (const url of targets) {
    const r = job.byUrl.get(url);
    const page = job.pages.get(url);
    if (!r || !page) { out.push({ url, error: 'Not available (page failed to load)' }); continue; }
    const site = await getSite(job, page.origin);
    const g = generateSchema(r, page, site);
    const nodes = [].concat(g.graph?.['@graph'] || g.graph);
    out.push({
      mismatches: contentMismatches(nodes, page),
      duplicates: duplicateTypes(nodes),
      url,
      pageType: r.pageType,
      pageTypeLabel: r.pageTypeLabel,
      existingTypes: r.existingTypes,
      types: g.types,
      newTypes: g.types.filter((t) => !satisfied(t, r.existingTypes)),
      todos: g.todos,
      jsonld: g.graph,
      script: scriptTag(g.graph),
      replacesExisting: r.existingTypes.length > 0,
      // The page's current markup, for the before/after comparison (single page only: it can be large).
      existing: single ? (page.schema.entities || []) : undefined,
    });
  }
  return out;
}

const CSV_COLS = ['URL', 'Final URL', 'HTTP', 'Status', 'Page Type', 'Confidence', 'Type Overridden', 'Existing Schema',
  'Required Schema', 'Missing Required', 'Missing Recommended', 'Errors', 'Warnings', 'Issues', 'Needs Review', 'Noindex', 'Fetch Error'];

export function csvCell(v) {
  const s = v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function resultsCsv(job) {
  const rows = [CSV_COLS];
  for (const r of job.results) {
    rows.push([r.url, r.finalUrl, r.httpStatus, r.status, r.pageTypeLabel, r.confidence, r.overridden ? 'yes' : '',
      r.existingTypes, r.required, r.missing, r.missingRecommended, r.errorCount, r.warningCount,
      (r.issues || []).map((i) => i.message).join(' | '), (r.review || []).map((f) => f.message).join(' | '), r.noindex ? 'yes' : '', r.error]);
  }
  return '﻿' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
