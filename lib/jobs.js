import { fetchUrl, pool } from './http.js';
import { discoverUrls, urlsFromText, normalizeInputUrl, googleSheetCsvUrl } from './sitemap.js';
import { extractPage, siteProfile } from './extract.js';
import { classify } from './classify.js';
import { PAGE_TYPES, recommendFor, satisfied } from './schemaTypes.js';
import { generateSchema, scriptTag } from './generate.js';
import { parseRobots } from './robots.js';
import { resolveHtml, isBlockedPage, isSoft404, openInBrowser, hasRenderer } from './jsSchema.js';
import { firstSaved } from './wayback.js';
import { toIso } from './dates.js';
import { validateBlocks, vocabReady } from './vocabCore.js';
import { articleFacts } from './analyze.js';
import { reviewFlags, contentMismatches, duplicateTypes } from './review.js';

const jobs = new Map();
const RETRY_PAUSE_MS = Number(globalThis.process?.env?.RETRY_PAUSE_MS ?? 3000);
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
    probes: new Map(),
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

/** Failures worth a second try: timeouts, dropped connections, "busy" answers. Not 404, 403 or 500. */
function isTemporary(r) {
  return r.status === 'error' && ([408, 429, 502, 503, 504].includes(r.httpStatus) || /timed out|didn't open|network error|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR|socket/i.test(r.error || ''));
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
  // How many scanned pages sit under each URL: /blog/insurance with posts below it is a category, not a post.
  job.children = new Map();
  for (const u of urls) {
    const { origin, pathname } = new URL(u);
    const segs = pathname.split('/').filter(Boolean);
    for (let i = 1; i < segs.length; i++) { const k = `${origin}/${segs.slice(0, i).join('/')}`; job.children.set(k, (job.children.get(k) || 0) + 1); }
  }
  job.phase = 'scanning';
  job.message = `Scanning ${urls.length} URLs…`;

  const retry = [];
  const record = (r) => {
    job.results.push(r);
    job.byUrl.set(r.url, r);
    job.done++;
    job.message = `Scanned ${job.done} of ${job.total}`;
  };
  await pool(urls, job.settings.concurrency, async (url) => {
    const r = await scanUrl(job, url);
    if (job.settings.delayMs) await sleep(job.settings.delayMs);
    // Clients read results by position, so a page that may recover is held back, not replaced later.
    if (isTemporary(r) || r.recheck) { retry.push(r); return; }
    record(r);
  }, () => job.cancelled);

  // Second, gentler pass for pages that were slow or briefly unavailable.
  if (retry.length && !job.cancelled) {
    job.message = `Checking ${retry.length} slow page${retry.length > 1 ? 's' : ''} again…`;
    await sleep(RETRY_PAUSE_MS);
    let failedInRow = 0;
    await pool(retry.splice(0), 2, async (first) => {
      if (job.cancelled || failedInRow >= 8) { record(first); return; } // the site is down, not slow
      const r = await scanUrl(job, first.url);
      const failed = isTemporary(r);
      failedInRow = failed || r.recheck ? failedInRow + 1 : 0;
      if (failed && first.recheck) record(first); // the first look at least found something
      else record(failed ? { ...r, error: `${r.error} (tried twice)` } : r);
    });
  }
  retry.forEach(record);

  job.phase = job.cancelled ? 'cancelled' : 'done';
  job.message = job.cancelled ? `Stopped after ${job.done} URLs` : `Finished: ${job.done} URLs scanned`;
  job.finishedAt = Date.now();
}

function getSite(job, origin) {
  if (!job.sites.has(origin)) {
    const p = (async () => {
      try {
        const res = await fetchUrl(origin + '/');
        const { html } = res.ok ? await resolveHtml(res.text, res.url, { render: job.settings.renderJs }) : { html: '' };
        return siteProfile(html ? extractPage(html, res.url) : null, origin);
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
    const render = job.settings.renderJs;
    // 403, or an "are you human?" page: the site refuses automated requests, not necessarily this browser.
    if (res.status === 403 || res.status === 202 || (res.ok && isBlockedPage(res.text))) {
      const own = render ? await openInBrowser(res.url) : null;
      if (!own) return { ...base, error: BLOCKED };
      return (await analysePage(job, url, base, { html: own.html, via: 'browser', checked: true }, own.html)).result;
    }
    if (!res.ok) return { ...base, error: `HTTP ${res.status}` };
    if (res.contentType && !/html|xhtml/i.test(res.contentType)) return { ...base, error: `Not an HTML page (${res.contentType.split(';')[0]})` };
    // Schema added by JavaScript isn't in the raw HTML: check in a browser before saying there is none.
    const seen = await resolveHtml(res.text, res.url, { render });
    const canOpen = render && hasRenderer();
    // Nothing in the HTML and the browser couldn't open it: we don't know, so never call it "No schema".
    if (canOpen && seen.via === 'unrendered' && !seen.opened) return { ...base, error: seen.blocked ? BLOCKED : UNOPENED };
    const first = await analysePage(job, url, base, seen, res.text);
    // Read, but not with confidence: look again at the end, when the browser is less busy.
    if (canOpen && ['embedded', 'unrendered'].includes(seen.via)) first.result.recheck = true;
    if (!render || seen.checked || seen.via !== 'html' || first.result.status === 'complete' || !/<script\b/i.test(res.text)) return first.result;
    // Some schema is there but not all: JavaScript may add the rest. Pages made from the same
    // template behave alike, so open three of each kind, and all of them if any gains something.
    const probe = await joinProbe(job, `${first.page.origin}|${new URL(res.url).pathname.split('/')[1]}|${first.result.pageType}|${[...first.result.existingTypes].sort()}`);
    if (!probe) return first.result;
    let more = null;
    try { more = await resolveHtml(res.text, res.url, { render, force: true }); } finally { probe(more?.via === 'browser'); }
    return more.via === 'browser' || more.movedTo ? (await analysePage(job, url, base, more, res.text)).result : first.result;
  } catch (e) {
    return { ...base, error: e.message };
  }
}

const UNOPENED = "The page didn't open in the browser, so its schema couldn't be checked";
const BLOCKED = 'This site refuses automated checks. Open the page in Chrome and use the side panel ("This tab")';

/** Should this page be opened too? Returns a callback for the outcome, or null for no. */
async function joinProbe(job, key) {
  if (!job.probes.has(key)) job.probes.set(key, { tries: [], gained: false });
  const p = job.probes.get(key);
  if (p.gained) return () => {};
  if (p.tries.length < 3) {
    let done;
    p.tries.push(new Promise((r) => { done = r; }));
    return (gained) => { p.gained ||= gained; done(); };
  }
  await Promise.all(p.tries);
  return p.gained ? () => {} : null;
}

async function analysePage(job, url, base, seen, rawHtml) {
  const page = extractPage(seen.html, base.finalUrl);
  const site = await getSite(job, page.origin);
  job.pages.set(url, page);
  // Google reads noindex in the first HTML and may stop there, whatever JavaScript does later.
  const rawNoindex = seen.via === 'browser' && extractPage(rawHtml, base.finalUrl).noindex;
  const noindexByHtml = rawNoindex && !page.noindex;
  page.noindex ||= rawNoindex;
  const cls = classify(page, base.finalUrl, { childCount: job.children.get(url.split(/[?#]/)[0].replace(/\/+$/, '')) || 0 });
  // After classify(): these come from more sources than the signals its scoring was tuned on.
  const facts = articleFacts(seen.html, base.finalUrl, page, site.name);
  // On index pages a date in the text belongs to one of the posts listed there.
  if (['home', 'listing', 'product_category'].includes(cls.type)) {
    for (const k of ['published', 'modified']) if (facts[k] && !/schema|<meta/.test(facts[k].source)) facts[k] = null;
    facts.byline = null;
  }
  page.published = facts.published?.value || null;
  page.modified = facts.modified?.value || null;
  page.byline = facts.byline;
  const result = evaluate({
    ...base,
    title: page.title,
    redirected: base.finalUrl !== url,
    canonical: page.canonical,
    canonicalMismatch: !!page.canonical && page.canonical.replace(/\/$/, '') !== base.finalUrl.replace(/\/$/, ''),
    noindex: page.noindex,
    noindexByHtml,
    soft404: isSoft404(seen.html),
    movedTo: seen.movedTo || '',
    detectedType: cls.type,
    confidence: cls.confidence,
    reasons: cls.reasons,
    alternatives: cls.alternatives,
    existingTypes: page.schema.types,
    topTypes: page.schema.topTypes,
    sources: page.schema.sources,
    schemaVia: seen.via,
    published: facts.published,
    modified: facts.modified,
    author: facts.byline?.name || '',
    dateConflict: facts.dateConflict,
    issues: page.schema.issues,
    faqCount: page.faqs.length,
    videoCount: page.videos.length,
  }, page, cls.type);
  return { result, page };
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

/** Re-evaluate one result with changes and put it back in its place. */
function amend(job, url, changes, pageType) {
  const r = job.byUrl.get(url);
  const page = job.pages.get(url);
  if (!r || !page) throw new Error('URL not found in this scan (or it failed to load)');
  const updated = evaluate({ ...r, ...changes }, page, pageType || r.pageType);
  job.results[job.results.indexOf(r)] = updated;
  job.byUrl.set(url, updated);
  return updated;
}

export function overrideType(job, url, pageType) {
  if (!PAGE_TYPES[pageType]) throw new Error('Unknown page type');
  return amend(job, url, { overridden: pageType !== job.byUrl.get(url)?.detectedType }, pageType);
}

/** The user settles a page's publish date; it goes into the generated code. */
export function setPublished(job, url, date) {
  const value = toIso(date);
  if (!value) throw new Error('Enter a full date, like 2024-05-27');
  const updated = amend(job, url, { published: { value, source: 'set by you' }, dateConflict: null });
  job.pages.get(url).published = value;
  return updated;
}

/** Look pages up in the Wayback Machine, two at a time to be kind to it. */
export async function checkWayback(job, urls) {
  const out = [];
  await pool([].concat(urls || []).slice(0, 10).filter((u) => job.pages.has(u)), 2, async (url) => {
    const saved = job.byUrl.get(url)?.wayback;
    out.push(amend(job, url, { wayback: saved && !saved.error ? saved : await firstSaved(url) }));
  });
  return out;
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

/** Run generated code through the validator. Blanks the user still has to fill in are counted apart from real problems. */
export function checkCode(graph) {
  if (!vocabReady()) return null;
  const report = validateBlocks([{ format: 'JSON-LD', data: graph }]);
  const issues = []; let blanks = 0;
  const walk = (n, trail) => {
    const note = (list, where) => { for (const i of list || []) { if (/still holds a placeholder/.test(i.message)) blanks++; else issues.push({ severity: i.severity, message: `${where}: ${i.message}` }); } };
    note(n.issues, trail);
    for (const p of n.props || []) { note(p.issues, `${trail}.${p.name}`); for (const it of p.items || []) if (it.node) walk(it.node, `${trail}.${p.name}`); }
  };
  report.items.forEach((it) => walk(it, it.type));
  const { errors } = report; const warnings = issues.filter((i) => i.severity !== 'error').length;
  return { status: errors ? 'errors' : blanks ? 'blanks' : 'passed', errors, warnings, blanks, issues, report };
}

export async function generateFor(job, urls, { details } = {}) {
  const targets = urls?.length ? urls : job.results.map((r) => r.url);
  const single = targets.length === 1;
  const out = [];
  for (const url of targets) {
    const r = job.byUrl.get(url);
    const page = job.pages.get(url);
    if (!r || !page) { out.push({ url, error: 'Not available (page failed to load)' }); continue; }
    const site = await getSite(job, page.origin);
    const g = generateSchema(r, page, site, { details });
    const nodes = [].concat(g.graph?.['@graph'] || g.graph);
    const { report, ...validation } = checkCode(g.graph) || {};
    out.push({
      validation: validation.status ? validation : null,
      report: single ? report : undefined, // the full tree is large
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
