// Reads product-like data from embedded app state (Next.js __NEXT_DATA__,
// Nuxt, and other JSON <script> blocks). Many headless/CMS sites render images
// and variants only from this state, so it never appears as plain HTML.

import { stripTags } from './html.js';

const IMG = /^https?:\/\/[^\s"']+\.(?:jpe?g|png|webp|avif|gif)(?:\?[^\s"']*)?$/i;
const SKIP_KEY = /formats|logo|icon|marketplace|nutrient|sign|badge|thumb|avatar|seo|social|og|meta|banner_mobile/i;

function parseStates(html) {
  const out = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/type=["']application\/json["']|id=["'](__NEXT_DATA__|__NUXT_DATA__|__NUXT__)["']/i.test(m[1])) continue;
    try { out.push(JSON.parse(m[2])); } catch { /* ignore */ }
  }
  return out;
}

const flat = (o) => (o && typeof o === 'object' && !Array.isArray(o) && o.attributes && typeof o.attributes === 'object' ? { ...o, ...o.attributes } : o);
const pick = (o, keys) => { for (const k of keys) if (typeof o[k] === 'string' && o[k].trim()) return o[k].trim(); return ''; };
const nameOf = (o) => pick(o, ['name', 'Name', 'title', 'Title', 'productName', 'ProductName']);
const slugOf = (o) => pick(o, ['slug', 'Slug', 'handle', 'url_key', 'path']);

function imagesOf(o, depth = 0, out = []) {
  if (depth > 5 || !o || typeof o !== 'object') return out;
  for (const [k, v] of Object.entries(o)) {
    if (SKIP_KEY.test(k)) continue;
    if (typeof v === 'string') { if (IMG.test(v) && !out.includes(v)) out.push(v); }
    else if (typeof v === 'object') imagesOf(v, depth + 1, out);
  }
  return out;
}

/** Walk state, decoding JSON-in-string values (common with CMS payloads). */
function walk(node, visit, depth = 0, seen = new Set()) {
  if (depth > 40 || node == null) return;
  if (typeof node === 'string') {
    if (node.length > 50 && /^[[{]/.test(node)) { try { walk(JSON.parse(node), visit, depth + 1, seen); } catch { /* not JSON */ } }
    return;
  }
  if (typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  visit(node);
  for (const v of Object.values(node)) walk(v, visit, depth + 1, seen);
}

function toItem(o) {
  const f = flat(o);
  return {
    name: nameOf(f),
    slug: slugOf(f),
    brand: pick(f, ['brand', 'Brand', 'vendor', 'Vendor']) || (typeof f.brand === 'object' ? nameOf(flat(f.brand) || {}) : ''),
    description: stripTags(pick(f, ['description', 'Description', 'shortDescription', 'ShortDescription', 'SubTitle'])).slice(0, 500),
    sku: pick(f, ['sku', 'SKU', 'Sku']),
    gtin: pick(f, ['gtin', 'gtin13', 'ean', 'EAN', 'barcode']),
    images: imagesOf(f),
    raw: f,
  };
}

const NOT_OWN = /related|recommend|similar|more_?|product|cta|navigation|menu|footer|header|global|campaign|seo|share/i;

/** Main entity for this URL in the embedded state (matched by slug, then name). */
function findMain(states, pageUrl, pageName) {
  const slug = decodeURIComponent(new URL(pageUrl).pathname.split('/').filter(Boolean).pop() || '').toLowerCase();
  const pname = (pageName || '').toLowerCase().trim();
  let main = null; let mainScore = 0;
  for (const st of states) {
    walk(st, (o) => {
      if (Array.isArray(o)) return;
      const f = flat(o);
      const n = nameOf(f); const s = slugOf(f).toLowerCase();
      if (!n) return;
      const score = (s && s === slug ? 3 : 0) + (pname && n.toLowerCase() === pname ? 2 : 0);
      if (score > mainScore) { main = o; mainScore = score; }
    });
  }
  return main;
}

/** Images belonging to the entity itself: its image fields plus <img> inside rich text. */
function ownImages(o, depth = 0, out = []) {
  if (depth > 8 || !o || typeof o !== 'object') return out;
  for (const [k, v] of Object.entries(o)) {
    if (NOT_OWN.test(k) || SKIP_KEY.test(k)) continue;
    if (typeof v === 'string') {
      if (IMG.test(v)) { if (!out.includes(v)) out.push(v); }
      else if (v.includes('<img')) for (const m of v.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) if (/^https?:/.test(m[1]) && !out.includes(m[1])) out.push(m[1]);
    } else if (typeof v === 'object') ownImages(v, depth + 1, out);
  }
  return out;
}

/** Blog post / article data from embedded state. */
export function embeddedArticle(html, pageUrl, pageName) {
  const states = parseStates(html);
  const main = states.length ? findMain(states, pageUrl, pageName) : null;
  if (!main) return null;
  const f = flat(main);
  const author = f.author || f.Author || f.authors || f.writer;
  const authorName = typeof author === 'string' ? author : author ? nameOf(flat([].concat(author.data ?? author)[0] || {})) || pick(flat([].concat(author.data ?? author)[0] || {}), ['username', 'fullName', 'full_name']) : '';
  return {
    name: nameOf(f),
    description: stripTags(pick(f, ['excerpt', 'summary', 'banner_description', 'description', 'Description', 'subtitle', 'SubTitle', 'intro'])).slice(0, 300),
    images: ownImages(f).filter((u) => !/logo|icon|sprite|placeholder|veg_|nonveg|badge/i.test(u))
      .filter((u, i, all) => !/\/(large|medium|small|thumbnail)_/.test(u) || !all.includes(u.replace(/\/(large|medium|small|thumbnail)_/, '/'))),
    published: pick(f, ['datePublished', 'date', 'publishDate', 'publish_date', 'published_at', 'publishedDate', 'postDate', 'publishedAt', 'createdAt', 'created_at']),
    modified: pick(f, ['dateModified', 'modifiedDate', 'updated_at', 'lastModified', 'updatedAt']),
    author: authorName,
  };
}

/**
 * @returns {{ main: item|null, variants: item[] }}
 */
export function embeddedProducts(html, pageUrl, pageName) {
  const states = parseStates(html);
  if (!states.length) return { main: null, variants: [] };
  const slug = decodeURIComponent(new URL(pageUrl).pathname.split('/').filter(Boolean).pop() || '').toLowerCase();
  const pname = (pageName || '').toLowerCase().trim();
  let main = null; let mainScore = 0;
  for (const st of states) {
    walk(st, (o) => {
      if (Array.isArray(o)) return;
      const f = flat(o);
      const n = nameOf(f); const s = slugOf(f).toLowerCase();
      if (!n) return;
      const score = (s && s === slug ? 3 : 0) + (pname && n.toLowerCase() === pname ? 2 : 0);
      if (score > mainScore) { main = o; mainScore = score; }
    });
  }
  if (!main) return { main: null, variants: [] };
  // Variants: the first array inside the main entity whose items are named + imaged.
  let variants = [];
  walk(flat(main), (o) => {
    if (variants.length) return;
    const arr = Array.isArray(o) ? o : (Array.isArray(o.data) ? o.data : null);
    if (!arr || arr.length < 2) return;
    const items = arr.filter((x) => x && typeof x === 'object').map(toItem).filter((x) => x.name && x.images.length);
    if (items.length >= 2 && items.length >= arr.length * 0.6) variants = items;
  });
  const m = toItem(main);
  const vImgs = new Set(variants.flatMap((v) => v.images));
  m.images = m.images.filter((u) => !vImgs.has(u) && !/logo|screenshot|thumb|icon|sprite|placeholder/i.test(u));
  return { main: m, variants: variants.slice(0, 50) };
}
