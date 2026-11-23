import { fetchUrl, pool } from './http.js';
import { decode, absUrl, openTags, parseAttrs } from './html.js';

const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|zip|rar|gz|7z|tar|mp4|webm|mov|avi|mp3|wav|ogg|docx?|xlsx?|pptx?|csv|xml|rss|atom|css|js|json|txt|woff2?|ttf|eot|exe|dmg|apk)$/i;
const FALLBACK_SITEMAPS = ['/sitemap.xml', '/sitemap_index.xml', '/sitemap-index.xml', '/wp-sitemap.xml', '/sitemap/sitemap.xml', '/sitemap.txt'];
const MAX_CHILD_SITEMAPS = 150;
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

function parseSitemap(text) {
  const isXml = /<(urlset|sitemapindex)[\s>]/i.test(text);
  if (!isXml) {
    if (/<html[\s>]/i.test(text)) return { kind: 'invalid', locs: [] };
    const locs = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^https?:\/\//i.test(l));
    return { kind: locs.length ? 'urlset' : 'invalid', locs };
  }
  const kind = /<sitemapindex[\s>]/i.test(text) ? 'index' : 'urlset';
  const locs = [...text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([\s\S]*?)\s*(?:\]\]>)?\s*<\/loc>/gi)]
    .map((m) => decode(m[1].trim()));
  return { kind, locs };
}

function sameSite(url, host) {
  try { return bareHost(new URL(url).hostname) === host; } catch { return false; }
}

function keepUrl(url, host) {
  if (!sameSite(url, host)) return false;
  const p = new URL(url).pathname;
  return !SKIP_EXT.test(p) && !/\/(wp-admin|wp-json|cart|checkout|my-account|login|feed)(\/|$)/i.test(p);
}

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
        if (!seen.has(u)) { seen.add(u); out.push(u); progressed = true; break; }
      }
      if (out.length >= max) break;
    }
  }
  return out;
}

async function crawlForUrls(origin, homepageHtml, host, max, log) {
  const seen = new Set([origin + '/']);
  const found = [origin + '/'];
  let frontier = [origin + '/'];
  const htmlCache = new Map([[origin + '/', homepageHtml]]);
  const fetchBudget = Math.min(40, max);
  let fetched = 0;
  for (let depth = 0; depth < 3 && frontier.length && found.length < max; depth++) {
    const next = [];
    await pool(frontier.slice(0, fetchBudget - fetched), 4, async (u) => {
      fetched++;
      let html = htmlCache.get(u);
      if (html == null) {
        try { const r = await fetchUrl(u); html = r.ok ? r.text : ''; } catch { html = ''; }
      }
      for (const tag of openTags(html, 'a')) {
        const href = absUrl(parseAttrs(tag).href, u);
        if (!href || !keepUrl(href, host)) continue;
        const clean = href.split('?')[0];
        if (seen.has(clean)) continue;
        seen.add(clean);
        if (found.length < max) { found.push(clean); next.push(clean); }
      }
    });
    log(`Crawled depth ${depth + 1}: ${found.length} URLs found`);
    frontier = next;
    if (fetched >= fetchBudget) break;
  }
  return found;
}

/**
 * Discover a domain's URLs from robots.txt / sitemaps (index + children, .gz ok),
 * falling back to a shallow link crawl when no sitemap exists.
 */
export async function discoverUrls(input, { max = 200, log = () => {} } = {}) {
  log('Resolving domain…');
  const { origin, homepage } = await resolveOrigin(input);
  const host = bareHost(new URL(origin).hostname);
  const info = { origin, source: 'sitemap', sitemaps: [], robotsSitemaps: 0, totalFound: 0, scanned: 0, truncated: false };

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

  async function readSitemap(url) {
    if (visited.has(url) || visited.size >= MAX_CHILD_SITEMAPS || collected >= MAX_COLLECTED) return false;
    visited.add(url);
    let res;
    try { res = await fetchUrl(url, { accept: 'application/xml,text/xml,*/*', maxBytes: 50_000_000, timeout: 30000 }); }
    catch (e) { info.sitemaps.push({ url, error: e.message }); return false; }
    if (!res.ok) { info.sitemaps.push({ url, error: `HTTP ${res.status}` }); return false; }
    const { kind, locs } = parseSitemap(res.text);
    if (kind === 'invalid') { info.sitemaps.push({ url, error: 'Not a sitemap' }); return false; }
    if (kind === 'index') {
      info.sitemaps.push({ url, type: 'index', children: locs.length });
      log(`Sitemap index with ${locs.length} child sitemaps`);
      await pool(locs, 4, (child) => readSitemap(child));
      return true;
    }
    const urls = locs.filter((u) => keepUrl(u, host));
    collected += urls.length;
    info.sitemaps.push({ url, type: 'urlset', urls: urls.length });
    buckets.push({ sitemap: url, urls });
    log(`Read ${visited.size} sitemap(s), ${collected} URLs so far…`);
    return true;
  }

  for (const s of seeds) await readSitemap(s);
  if (!buckets.length) {
    for (const path of FALLBACK_SITEMAPS) {
      if (await readSitemap(origin + path) && buckets.length) break;
    }
  }

  let urls;
  if (buckets.length) {
    // Put the homepage first so the site profile & homepage are always included.
    const all = new Set(buckets.flatMap((b) => b.urls));
    info.totalFound = all.size;
    buckets.unshift({ sitemap: 'homepage', urls: [origin + '/'] });
    urls = roundRobin(buckets, max);
    info.truncated = info.totalFound > urls.length;
  } else {
    log('No sitemap found — crawling internal links…');
    info.source = 'crawl';
    urls = await crawlForUrls(origin, homepage.text, host, max, log);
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
