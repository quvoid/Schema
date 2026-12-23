// Pages whose schema is added by JavaScript (Angular, Next.js, tag managers…)
// have no JSON-LD in the HTML the server sends. Before reporting "no schema",
// open them in a real browser and read the finished page.
import { parseAttrs } from './html.js';

let renderer = null;
/** The host's "open this URL in a browser and return the finished HTML" function. */
export function setRenderer(fn) { renderer = fn; }

const isJsonLd = (attrs) => /application\/ld\+json/i.test(parseAttrs(`<script ${attrs}>`).type || '');
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;

/** Number of JSON-LD script tags in the markup itself. */
export function countJsonLd(html) {
  let n = 0;
  for (const m of html.matchAll(SCRIPT)) if (isJsonLd(m[1])) n++;
  return n;
}

/** JSON-LD kept inside a page's data blobs (Angular ng-state, __NEXT_DATA__, …). */
export function embeddedJsonLd(html) {
  const found = new Set();
  const visit = (node, depth) => {
    if (depth > 40 || node == null) return;
    if (typeof node === 'string') {
      if (!/@context|ld\+json/.test(node)) return;
      const scripts = [...node.matchAll(SCRIPT)].filter((m) => isJsonLd(m[1]));
      if (scripts.length) { for (const m of scripts) found.add(m[2].trim()); return; }
      const s = node.trim();
      if (!/^[[{]/.test(s)) return;
      let data;
      try { data = JSON.parse(s); } catch { return; }
      if (isSchema(data)) found.add(s); else visit(data, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    if (isSchema(node)) { found.add(JSON.stringify(node)); return; }
    for (const v of Object.values(node)) visit(v, depth + 1);
  };
  for (const m of html.matchAll(SCRIPT)) {
    const a = parseAttrs(`<script ${m[1]}>`);
    if (!/^application\/json$/i.test(a.type || '') && !/^__(NEXT|NUXT)/.test(a.id || '')) continue;
    if (!/@context|ld\+json|ld\\u002bjson/i.test(m[2])) continue;
    try { visit(JSON.parse(m[2]), 0); } catch { /* not JSON */ }
  }
  return [...found];
}
const isSchema = (o) => {
  const one = Array.isArray(o) ? o[0] : o;
  return !!one && typeof one === 'object' && /schema\.org/i.test(JSON.stringify(one['@context'] ?? '')) && !!(one['@type'] || one['@graph']);
};

/** Could JavaScript be adding schema that the raw HTML doesn't show? */
export function needsRender(html) {
  if (!/<script\b/i.test(html)) return false;
  if (embeddedJsonLd(html).length > countJsonLd(html)) return true;
  return !countJsonLd(html) && !/<[a-z][^>]*\bitemtype\s*=/i.test(html) && !/\btypeof\s*=\s*["']/i.test(html);
}

/**
 * The HTML to analyse for a fetched page.
 * via: 'html' (as sent) | 'browser' (JavaScript added schema) |
 *      'embedded' (couldn't render; schema read from the page's data, may be incomplete) |
 *      'unrendered' (no schema in the HTML, and it couldn't be checked in a browser)
 */
export async function resolveHtml(html, url, { render = true } = {}) {
  if (!needsRender(html)) return { html, via: 'html' };
  if (render && renderer) {
    try {
      const done = await renderer(url);
      if (done) return countJsonLd(done) > countJsonLd(html) ? { html: done, via: 'browser' } : { html, via: 'html' };
    } catch { /* fall through to what the raw HTML offers */ }
  }
  // Skip blocks that are already in the page as real tags.
  const key = (s) => { try { return JSON.stringify(JSON.parse(s)); } catch { return s.trim(); } };
  const present = new Set([...html.matchAll(SCRIPT)].filter((m) => isJsonLd(m[1])).map((m) => key(m[2])));
  const blocks = embeddedJsonLd(html).filter((b) => !present.has(key(b)));
  if (!blocks.length) return { html, via: 'unrendered' };
  return { html: html + blocks.map((b) => `\n<script type="application/ld+json">${b.replace(/<\/script/gi, '<\\/script')}</script>`).join(''), via: 'embedded' };
}
