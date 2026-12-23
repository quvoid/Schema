import { fetchUrl, pool } from './http.js';
import { decode, absUrl, openTags, parseAttrs } from './html.js';
import { isShell, resolveHtml, isBlockedPage, openInBrowser } from './jsSchema.js';

const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|zip|rar|gz|7z|tar|mp4|webm|mov|avi|mp3|wav|ogg|docx?|xlsx?|pptx?|csv|xml|rss|atom|css|js|json|txt|woff2?|ttf|eot|exe|dmg|apk)$/i;
const FALLBACK_SITEMAPS = ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml', '/wp-sitemap.xml', '/sitemap.xml.gz', '/sitemap/sitemap.xml', '/sitemaps/sitemap.xml', '/sitemap.txt'];
const MAX_CHILD_SITEMAPS = 500;
const THIN = 50; // fewer pages than this and the sitemap may be leaving most of the site out
const SITEMAP_BUDGET_MS = 60_000;
const CRAWL_BUDGET_MS = 40_000;
const MAX_COLLECTED = 100_000;

export function bareHost(h) { return h.toLowerCase().replace(/^www\./, ''); }

export function normalizeInputUrl(raw) {
  let s = String(raw || '').trim().replace(/^["'<]+|[">',;]+$/g, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    if (!/^[\w.-]+\.[a-z]{2,}(?::\d+)?(\/|$)/i.test(s)) return null;
    s = 'https://' + s;
  }
  try {
    const u = new URL(s);
    u.hash = '';
    return u.href;
  } catch { return null; }
}

/** Resolve "example.com" to the origin the site actually serves (https/www redirects). */
async function resolveOrigin(input) {
  const start = normalizeInputUrl(input);
  if (!start) throw new Error('Enter a valid domain, e.g. example.com');
  const host = new URL(start).host;
  // Many sites only answer on www. (or only without it), so try both.
  const alt = host.startsWith('www.') ? host.slice(4) : `www.${host}`;
  const attempts = [`https://${host}/`, `https://${alt}/`, `http://${host}/`, `http://${alt}/`];
  let lastErr;
  for (const a of attempts) {
    try {
      const res = await fetchUrl(a, { timeout: 10000 });
      return { origin: new URL(res.url).origin, homepage: res };
    } catch (e) { lastErr = e; }
  }
  throw new Error(`Could not reach ${host}: ${lastErr?.message}`);
}

/** A <loc> that is itself a sitemap: /blogsitemap.xml, /sitemap-2.xml.gz, /sitemap.php?page=2 */
const isSitemapUrl = (u) => { try { const x = new URL(u); return /\.xml(\.gz)?$/i.test(x.pathname) || /sitemap[^/]*\.(txt|php|ashx|aspx)$/i.test(x.pathname); } catch { return false; } };

function parseSitemap(text, base) {
  const full = (l) => l.map((u) => absUrl(decode(u.trim()), base)).filter(Boolean);
  // Any namespace prefix (<sm:loc>), but not <image:loc> or <video:…>: those are files, not pages.
  const kind = /<(?:\w+:)?sitemapindex[\s>]/i.test(text) ? 'index' : /<(?:\w+:)?urlset[\s>]/i.test(text) ? 'urlset' : null;
  if (kind) {
    const locs = [...text.matchAll(/<(?!image:|video:|news:)(?:\w+:)?loc>\s*(?:<!\[CDATA\[)?\s*([\s\S]*?)\s*(?:\]\]>)?\s*<\/(?:\w+:)?loc>/gi)].map((m) => m[1]);
    return { kind, locs: full(locs) };
  }
  if (/<rss[\s>]|<feed[\s>]/i.test(text)) {
    const items = [...text.matchAll(/<(?:item|entry)[\s>][\s\S]*?<\/(?:item|entry)>/gi)].map((m) => /<link>\s*(?:<!\[CDATA\[)?\s*([^<\]]+)/i.exec(m[0])?.[1] || /<link[^>]*href=["']([^"']+)/i.exec(m[0])?.[1] || '');
    return { kind: 'urlset', locs: full(items.filter(Boolean)) };
  }
  if (/<html[\s>]|<!doctype html/i.test(text)) return { kind: 'invalid', locs: [] };
  const locs = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\//i.test(l));
  return { kind: locs.length ? 'urlset' : 'invalid', locs };
}

/** "/blog" from "example.com/blog"; '' when the input is a whole site. */
export function sectionPath(input) {
  const u = normalizeInputUrl(input);
  if (!u) return '';
  return new URL(u).pathname.replace(/\/(index\.(html?|php))?$/i, '').replace(/\/+$/, '');
}

/** Is the URL the section page itself or anything below it? (/blog matches /blog/x, not /blogger) */
export function inSection(url, section) {
  if (!section) return true;
  let p;
  try { p = new URL(url).pathname; } catch { return false; }
  const norm = (x) => { try { return decodeURI(x).toLowerCase(); } catch { return x.toLowerCase(); } };
  const a = norm(p).replace(/\/+$/, ''); const b = norm(section);
  return a === b || a.startsWith(b + '/');
}

/** hosts: one bare host, or several when a domain has moved (hdfcbank.com → hdfc.bank.in). */
function sameSite(url, hosts) {
  try { return [].concat(hosts).includes(bareHost(new URL(url).hostname)); } catch { return false; }
}

function keepUrl(url, hosts) {
  if (!sameSite(url, hosts)) return false;
  const p = new URL(url).pathname;
  if (/[{}]|%7B|%7D/i.test(p)) return false; // an unfilled template: /dictionary/{id}
  return !SKIP_EXT.test(p) && !/\/(wp-admin|wp-json|cart|checkout|my-account|login|feed)(\/|$)/i.test(p);
}

/** The same page listed with and without its last slash counts once. */
const pageKey = (u) => u.replace(/#.*$/, '').replace(/\/+(?=$|\?)/, '');

/** Interleave buckets so a capped sample still covers every sitemap (posts, pages, products…). */
function roundRobin(buckets, max) {
  const out = [];
  const seen = new Set();
  const lists = buckets.map((b) => b.urls.slice());
  let progressed = true;
  while (out.length < max && progressed) {
    progressed = false;
    for (const l of lists) {
      while (l.length) {
        const u = l.shift();
        if (!seen.has(pageKey(u))) { seen.add(pageKey(u)); out.push(u); progressed = true; break; }
      }
      if (out.length >= max) break;
    }
  }
  return out;
}

/** Pages built by JavaScript have no links until it has run. */
const withLinks = async (html, url) => (html && isShell(html) ? (await resolveHtml(html, url)).html : html);

async function crawlForUrls(start, startHtml, host, max, log, section = '') {
  const until = Date.now() + CRAWL_BUDGET_MS;
  const seen = new Set([pageKey(start)]);
  const found = [start];
  let frontier = [start];
  const htmlCache = new Map([[start, startHtml]]);
  const fetchBudget = Math.min(120, max);
  let fetched = 0;
  for (let depth = 0; depth < 3 && frontier.length && found.length < max; depth++) {
    const next = [];
    await pool(frontier.slice(0, fetchBudget - fetched), 6, async (u) => {
      fetched++;
      let html = htmlCache.get(u);
      if (html == null) {
        try { const r = await fetchUrl(u); html = r.ok ? r.text : ''; } catch { html = ''; }
      }
      html = await withLinks(html, u);
      for (const tag of openTags(html, 'a')) {
        const href = absUrl(parseAttrs(tag).href, u);
        if (!href || !keepUrl(href, host) || !inSection(href, section)) continue;
        const clean = href.split('?')[0];
        if (seen.has(pageKey(clean))) continue;
        seen.add(pageKey(clean));
        if (found.length < max) { found.push(clean); next.push(clean); }
      }
    }, () => Date.now() > until || found.length >= max);
    log(`Crawled depth ${depth + 1}: ${found.length} URLs found`);
    frontier = next;
    if (fetched >= fetchBudget || Date.now() > until) break;
  }
  return found;
}

/** Links on a page, without query strings. */
function linksIn(html, base) {
  return openTags(html, 'a').map((t) => absUrl(parseAttrs(t).href, base)).filter(Boolean).map((u) => u.split(/[?#]/)[0]);
}

/**
 * Discover a domain's URLs from robots.txt / sitemaps (index + children, .gz ok),
 * falling back to a shallow link crawl when no sitemap exists.
 * "example.com/blog" limits everything to that section of the site.
 */
export async function discoverUrls(input, { max = 200, log = () => {} } = {}) {
  log('Resolving domain…');
  let { origin, homepage } = await resolveOrigin(input);
  // The site turned us away. Its error page must never pass for a one-page site.
  const refused = [401, 403, 202, 429].includes(homepage.status) || isBlockedPage(homepage.text);
  const host = bareHost(new URL(origin).hostname);
  const hosts = [...new Set([host, bareHost(new URL(normalizeInputUrl(input)).hostname)])];
  const info = { origin, source: 'sitemap', sitemaps: [], robotsSitemaps: 0, totalFound: 0, scanned: 0, truncated: false, failed: 0, otherSites: 0 };

  // A section was asked for: open it, follow its redirect (/blog → /blogs/), and stay inside it.
  let section = sectionPath(input);
  let sectionPage = null;
  if (section) {
    log(`Opening ${section}…`);
    try {
      const r = await fetchUrl(origin + new URL(normalizeInputUrl(input)).pathname);
      const to = sectionPath(r.url);
      if (r.ok && sameSite(r.url, hosts) && to) { section = to; sectionPage = r; }
    } catch { /* the sitemap may still list it */ }
    info.section = section;
  }

  log('Reading robots.txt…');
  let seeds = [];
  try {
    const r = await fetchUrl(origin + '/robots.txt', { accept: 'text/plain,*/*' });
    if (r.ok) {
      seeds = [...r.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => absUrl(m[1], origin)).filter(Boolean);
      info.robotsSitemaps = seeds.length;
    }
  } catch { /* no robots */ }

  const visited = new Set();
  const buckets = [];
  let collected = 0;
  const until = Date.now() + SITEMAP_BUDGET_MS;
  const outOfTime = () => Date.now() > until || collected >= MAX_COLLECTED || visited.size >= MAX_CHILD_SITEMAPS;

  async function fetchSitemap(url, timeout) {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetchUrl(url, { accept: 'application/xml,text/xml,*/*', maxBytes: 50_000_000, timeout });
        if (res.ok || ![429, 500, 502, 503, 504].includes(res.status) || attempt) return res;
      } catch (e) { if (attempt || outOfTime()) throw e; }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  /** Read one sitemap; returns the sitemaps it points to. */
  async function readSitemap(url, expected) {
    const fail = (error) => { info.sitemaps.push({ url, error }); if (expected) info.failed++; return []; };
    let res;
    try { res = await fetchSitemap(url, expected ? 25000 : 12000); } catch (e) { return fail(e.message); }
    if (!res.ok) return fail(`HTTP ${res.status}`);
    const { kind, locs } = parseSitemap(res.text, res.url);
    if (kind === 'invalid') return fail('Not a sitemap');
    // Some sites list their other sitemaps among ordinary pages instead of in a sitemap index.
    const children = kind === 'index' ? locs : locs.filter(isSitemapUrl);
    if (kind === 'index') { info.sitemaps.push({ url, type: 'index', children: children.length }); return children; }
    const pages = locs.filter((u) => !isSitemapUrl(u));
    const urls = pages.filter((u) => keepUrl(u, hosts) && inSection(u, section));
    info.otherSites += pages.filter((u) => !sameSite(u, hosts)).length;
    collected += urls.length;
    info.sitemaps.push({ url, type: 'urlset', urls: urls.length, ...(children.length ? { children: children.length } : {}) });
    if (urls.length) buckets.push({ sitemap: url, urls });
    log(`Read ${visited.size} sitemap${visited.size === 1 ? '' : 's'}, ${collected.toLocaleString()} pages so far…`);
    return children;
  }

  /** Read sitemaps and everything they point to, level by level, several at a time. */
  async function readAll(start, expected) {
    let level = start;
    while (level.length && !outOfTime()) {
      const next = [];
      const fresh = [...new Set(level)].filter((u) => !visited.has(u));
      // With a section like /blog, sitemaps named after it come first in case time runs out.
      if (section) { const word = section.split('/').pop().toLowerCase(); fresh.sort((a, b) => b.toLowerCase().includes(word) - a.toLowerCase().includes(word)); }
      let started = 0;
      await pool(fresh, 6, async (u) => { started++; visited.add(u); next.push(...await readSitemap(u, expected)); }, outOfTime);
      info.unread = (info.unread || 0) + fresh.length - started;
      level = next; expected = true;
    }
    info.unread = (info.unread || 0) + level.filter((u) => !visited.has(u)).length;
  }
  const listedPages = () => new Set(buckets.flatMap((b) => b.urls).map(pageKey)).size;

  await readAll(seeds, true);
  // robots.txt may name only a video or news sitemap, or an address that no longer exists.
  if (listedPages() < THIN) {
    for (const path of FALLBACK_SITEMAPS) {
      if (outOfTime()) break;
      const before = listedPages();
      await readAll([origin + path], false);
      if (listedPages() > before && listedPages() >= THIN) break;
    }
  }

  if (refused && !listedPages()) {
    const own = await openInBrowser(origin + '/');
    if (!own) throw new Error(`${host} refuses automated checks, so its list of pages couldn't be read. Open its sitemap in Chrome and paste the addresses under "URL list".`);
    homepage = { ...homepage, text: own.html };
    info.refused = true;
  }

  let urls;
  if (section) {
    const key = (u) => u.replace(/\/+$/, '');
    const listed = [...new Map(buckets.flatMap((b) => b.urls).map((u) => [key(u), u])).values()];
    const have = new Set(listed.map(key));
    if (sectionPage && !have.has(key(sectionPage.url.split(/[?#]/)[0]))) { listed.unshift(sectionPage.url.split(/[?#]/)[0]); have.add(key(listed[0])); }
    // Pages the section links to that the sitemap leaves out.
    const extra = [];
    if (sectionPage && listed.length > 1) {
      for (const u of linksIn(await withLinks(sectionPage.text, sectionPage.url), sectionPage.url)) {
        if (keepUrl(u, hosts) && inSection(u, section) && !have.has(key(u))) { have.add(key(u)); extra.push(u); }
      }
    }
    if (listed.length > 1) {
      info.notInSitemap = extra.length;
      const all = [...listed, ...extra];
      info.totalFound = all.length;
      urls = all.slice(0, max);
      info.truncated = all.length > urls.length;
    } else {
      if (!sectionPage) throw new Error(`Nothing found under ${section} on ${host}. Check the path, or enter just ${host} to scan the whole site.`);
      log(`${section} isn't in the sitemap — following its links…`);
      info.source = 'crawl';
      urls = await crawlForUrls(sectionPage.url.split(/[?#]/)[0], sectionPage.text, hosts, max, log, section);
      info.totalFound = urls.length;
    }
  } else if (buckets.length) {
    // Put the homepage first so the site profile & homepage are always included.
    const listed = listedPages();
    buckets.unshift({ sitemap: 'homepage', urls: [origin + '/'] });
    // A sitemap with a handful of pages rarely covers the site: follow the links too.
    if (listed < THIN && listed < max) {
      log(`The sitemap lists only ${listed} page${listed === 1 ? '' : 's'}. Following links to find more…`);
      const have = new Set(buckets.flatMap((b) => b.urls).map(pageKey));
      const extra = (await crawlForUrls(origin + '/', homepage.text, hosts, max, log)).filter((u) => !have.has(pageKey(u)));
      if (extra.length) { buckets.push({ sitemap: 'links', urls: extra }); info.notInSitemap = extra.length; }
    }
    info.totalFound = listedPages();
    urls = roundRobin(buckets, max);
    info.truncated = info.totalFound > urls.length;
  } else {
    log('No sitemap found — crawling internal links…');
    info.source = 'crawl';
    urls = await crawlForUrls(origin + '/', homepage.text, hosts, max, log);
    info.totalFound = urls.length;
  }
  info.scanned = urls.length;
  return { origin, urls, info };
}

/** Pull every http(s) URL out of CSV/TSV/plain text. */
export function urlsFromText(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text).matchAll(/https?:\/\/[^\s,;"'<>|\t]+/gi)) {
    const u = normalizeInputUrl(m[0]);
    if (u && !seen.has(u)) { seen.add(u); out.push(u); }
  }
  // Bare domains/paths one per line (e.g. "example.com/page")
  for (const line of String(text).split(/\r?\n/)) {
    for (const cell of line.split(/[,;\t]/)) {
      const c = cell.trim().replace(/^"|"$/g, '');
      if (/^https?:/i.test(c) || !/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(c) || /@/.test(c)) continue;
      const u = normalizeInputUrl(c);
      if (u && !seen.has(u)) { seen.add(u); out.push(u); }
    }
  }
  return out;
}

/** Convert a Google Sheets share link into its CSV export URL. */
export function googleSheetCsvUrl(link) {
  const m = /docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(link || '');
  if (!m) return null;
  const gid = (/[#&?]gid=(\d+)/.exec(link) || [])[1] || '0';
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv&gid=${gid}`;
}
