// Pages built or completed by JavaScript (Angular, React, Next.js, Vue, tag managers…).
// Their HTML can have no schema, only part of it, or no content at all. Before
// reporting what is missing, open them in a real browser and read the finished page.
import { parseAttrs, scripts, stripTags } from './html.js';

let renderer = null;
let realBrowser = false;
/**
 * The host's "open this URL in a browser" function: url → { html, url } (or just html).
 * real: it is the user's own browser, so sites that refuse plain requests may still open.
 */
export function setRenderer(fn, { real = false } = {}) { renderer = fn; realBrowser = real; }

export const hasRenderer = () => !!renderer;

const isJsonLd = (attrs) => /application\/ld\+json/i.test(parseAttrs(`<script ${attrs}>`).type || '');
const jsonLdIn = (html) => scripts(html).filter((s) => isJsonLd(s.attrs)).map((s) => s.body);

/** Number of JSON-LD script tags that count (not commented out, not inside <template>). */
export const countJsonLd = (html) => jsonLdIn(html).length;

const isSchema = (o) => {
  const one = Array.isArray(o) ? o[0] : o;
  return !!one && typeof one === 'object' && /schema\.org/i.test(JSON.stringify(one['@context'] ?? '')) && !!(one['@type'] || one['@graph']);
};
const tryJson = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
/** Angular before v16 escaped its state blob its own way. */
const oldAngular = (s) => s.replace(/&(q|a|s|l|g);/g, (_, c) => ({ q: '"', a: '&', s: "'", l: '<', g: '>' }[c]));

/** The {…} or […] starting at i, honouring strings. */
function balanced(s, i) {
  let depth = 0; let quote = false;
  for (let j = i; j < s.length && j - i < 300_000; j++) {
    const c = s[j];
    if (quote) { if (c === '\\') j++; else if (c === '"') quote = false; } else if (c === '"') quote = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return s.slice(i, j + 1);
  }
  return '';
}

/** JSON-LD kept inside a page's own data or scripts, waiting for JavaScript to add it. */
export function embeddedJsonLd(html) {
  const found = new Map(); // normalised JSON → text
  const keep = (text, data) => { const k = JSON.stringify(data); if (!found.has(k)) found.set(k, text); };
  const visit = (node, depth) => {
    if (depth > 40 || node == null) return;
    if (typeof node === 'string') {
      if (!/@context|ld\+json/.test(node)) return;
      const tags = jsonLdIn(node);
      if (tags.length) { for (const t of tags) { const d = tryJson(t.trim()); if (d) keep(t.trim(), d); } return; }
      const s = node.trim();
      const data = /^[[{]/.test(s) ? tryJson(s) : undefined;
      if (data === undefined) { fromCode(s, depth + 1); return; }
      if (isSchema(data)) keep(s, data); else visit(data, depth + 1);
      return;
    }
    if (typeof node !== 'object') return;
    if (isSchema(node)) { keep(JSON.stringify(node), node); return; }
    for (const v of Object.values(node)) visit(v, depth + 1);
  };
  // Schema written out inside JavaScript: {"@context":"https://schema.org",…} as an object or a quoted string.
  const fromCode = (code, depth) => {
    if (depth > 6) return;
    for (const m of code.matchAll(/\{\s*"@context"/g)) { const t = balanced(code, m.index); const d = t && tryJson(t); if (isSchema(d)) keep(t, d); }
    if (!/\\"@context|\\u0022@context|ld\+json|\\x22@context/.test(code)) return;
    for (const m of code.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)) {
      if (m[1].length < 40 || !/@context/.test(m[1])) continue;
      const s = tryJson(`"${m[1].replace(/\\x([0-9a-f]{2})/gi, '\\u00$1').replace(/\\'/g, "'")}"`);
      if (typeof s === 'string') visit(s, depth + 1);
    }
  };
  let flight = ''; // Next.js app router streams the page in pieces: self.__next_f.push([1,"…"])
  for (const { attrs, body } of scripts(html)) {
    if (!/@context|ld\+json|ld\\u002bjson|&q;@context/i.test(body) && !/__next_f/.test(body)) continue;
    const a = parseAttrs(`<script ${attrs}>`);
    if (isJsonLd(attrs) || a.src) continue;
    if (/^application\/json$/i.test(a.type || '') || /^__(NEXT|NUXT)/.test(a.id || '')) {
      const data = tryJson(body) ?? tryJson(oldAngular(body));
      if (data !== undefined) visit(data, 0);
      continue;
    }
    const push = /self\.__next_f\.push\((\[[\s\S]*\])\)\s*;?\s*$/.exec(body);
    if (push) { const p = tryJson(push[1]); if (typeof p?.[1] === 'string') flight += p[1]; continue; }
    fromCode(body, 0);
  }
  if (/@context/.test(flight)) fromCode(flight, 0);
  return [...found.values()];
}

const words = (html) => { const t = stripTags(html.replace(/<(noscript|template|svg|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<head\b[\s\S]*?<\/head>/i, ' ')); return t ? t.split(/\s+/).length : 0; };

/** An almost empty page that JavaScript fills in later. */
export function isShell(html) { return /<script\b/i.test(html) && words(html) < 80; }

const titleOf = (html) => stripTags(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '');
/** A "prove you're human" or "access denied" page instead of the real one. */
export function isBlockedPage(html) {
  if (/^(just a moment|attention required|access denied|access to this page has been denied|are you (a )?(human|robot)|verify(ing)? (that )?you are|security check|pardon our interruption|request unsuccessful|robot or human|checking your browser|403\b|forbidden|error:? 403|error: the request could not be satisfied)/i.test(titleOf(html))) return true;
  return /cf-chl-|challenge-platform\/h\/|_Incapsula_Resource|px-captcha|captcha-delivery\.com|awsWafCookieDomainList/i.test(html) && words(html) < 150;
}
/** Says "not found" although the server answered OK, as single-page apps often do. */
export function isSoft404(html) {
  const h1 = stripTags(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] || '');
  const re = /^(?:error\s*)?404\b|^(?:sorry,?\s*|oops[!.,]*\s*)?(?:this |the |that )?page (?:is |was |could |can)?(?:not|n['’]t)(?: be)? (?:found|available)|^page (?:does not|doesn['’]t) exist|^not found$/i;
  return re.test(h1) || (re.test(titleOf(html)) && words(html) < 400);
}

/** Could JavaScript be adding schema or content that the raw HTML doesn't show? */
export function needsRender(html) {
  if (!/<script\b/i.test(html)) return false;
  if (isShell(html) || embeddedJsonLd(html).length > countJsonLd(html)) return true;
  return !countJsonLd(html) && !/<[a-z][^>]*\bitemtype\s*=/i.test(html) && !/\btypeof\s*=\s*["']/i.test(html);
}

const place = (u) => { const x = new URL(u); return x.hostname.replace(/^www\./, '') + decodeURI(x.pathname).replace(/\/+$/, '').toLowerCase(); };
function samePage(a, b) { try { return place(a) === place(b); } catch { return true; } }

/**
 * The HTML to analyse for a fetched page.
 * via: 'html' (as sent) | 'browser' (JavaScript added schema or content) |
 *      'embedded' (couldn't open it; schema read from the page's data, may be incomplete) |
 *      'unrendered' (nothing in the HTML, and it couldn't be checked in a browser)
 * opened: a browser showed the page, even if the reading wasn't conclusive.
 * checked: it was opened in a browser. movedTo: JavaScript sends visitors to another page.
 * force: open it even if the raw HTML looks complete.
 */
export async function resolveHtml(html, url, { render = true, force = false } = {}) {
  if (!force && !needsRender(html)) return { html, via: 'html' };
  let blocked = false; let opened = false;
  if (render && renderer) {
    try {
      const got = await renderer(url);
      const done = typeof got === 'string' ? { html: got, url } : got;
      if (done?.html) {
        blocked = isBlockedPage(done.html);
        if (!blocked) {
          if (!samePage(done.url || url, url)) return { html, via: 'html', checked: true, movedTo: done.url };
          const better = countJsonLd(done.html) > countJsonLd(html) || (isShell(html) && words(done.html) > words(html) + 50);
          opened = true;
          // Finding nothing only counts if the page had finished, and its own data holds no schema either.
          // Otherwise we probably looked too early.
          const tooEarly = !better && !countJsonLd(html) && (done.settled === false || embeddedJsonLd(html).length > 0);
          if (force || !tooEarly) return { html: better ? done.html : html, via: better ? 'browser' : 'html', checked: true };
        }
      }
    } catch { /* fall through to what the raw HTML offers */ }
  }
  if (force) return { html, via: 'html', blocked };
  // Skip blocks that are already in the page as real tags.
  const key = (s) => { const d = tryJson(s); return d === undefined ? s.trim() : JSON.stringify(d); };
  const present = new Set(jsonLdIn(html).map(key));
  const blocks = embeddedJsonLd(html).filter((b) => !present.has(key(b)));
  if (blocks.length) return { html: html + blocks.map((b) => `\n<script type="application/ld+json">${b.replace(/<\/script/gi, '<\\/script')}</script>`).join(''), via: 'embedded', blocked, opened };
  return { html, via: countJsonLd(html) ? 'html' : 'unrendered', blocked, opened };
}

/** A site that refuses plain requests (403) may open normally in the user's own browser. */
export async function openInBrowser(url) {
  if (!renderer || !realBrowser) return null;
  try {
    const got = await renderer(url);
    return got?.html && !isBlockedPage(got.html) && !isSoft404(got.html) && words(got.html) > 50 && samePage(got.url, url) ? got : null;
  } catch { return null; }
}
