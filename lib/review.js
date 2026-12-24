// Checks that need a human: duplicate markup, schema values that don't appear
// on the page, and type guesses the classifier isn't sure about.
import { normalizeType } from './schemaTypes.js';
import { olderThanClaimed } from './wayback.js';

// Types a page should only describe once.
const SINGLETON = /^(Organization|Corporation|LocalBusiness|WebSite|BreadcrumbList|WebPage|AboutPage|ContactPage|CollectionPage|ItemPage|ProfilePage|FAQPage|Product|ProductGroup|Article|NewsArticle|BlogPosting|Recipe|JobPosting|Event|Course)$/;
// Site-level and embedded-media nodes whose names needn't appear in the page text (a YouTube title comes from the player).
const SITE_LEVEL = /^(Organization|Corporation|LocalBusiness|WebSite|BreadcrumbList|WebPage|Person|Brand|ImageObject|VideoObject|SearchAction|ListItem|ItemList)$/;

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&[a-z#0-9]+;/g, ' ').replace(/(\d)[,\u00a0 ](?=\d{2,3}\b)/g, '$1').replace(/[^\p{L}\p{N}.]+/gu, ' ').trim();

/** Is `value` visible in `text`? Exact substring, or most of its words present. */
export function seenOnPage(value, text) {
  const v = norm(value);
  if (!v || v.length < 3) return true;
  if (text.includes(v)) return true;
  const words = v.split(' ').filter((w) => w.length > 2);
  if (!words.length) return true;
  return words.filter((w) => text.includes(w)).length / words.length >= 0.75;
}

function priceSeen(price, text) {
  const n = Number(String(price).replace(/[^\d.]/g, ''));
  if (!n) return true;
  const forms = new Set([String(n), n.toFixed(2), n.toLocaleString('en-US'), n.toLocaleString('en-US', { minimumFractionDigits: 2 }), n.toLocaleString('en-IN')]);
  const flat = text.replace(/,/g, '');
  return [...forms].some((f) => text.includes(f) || flat.includes(f.replace(/,/g, '')));
}

const typesOf = (n) => [].concat(n?.['@type'] || []).map(normalizeType);
const isTodo = (v) => typeof v === 'string' && v.startsWith('TODO');

function walk(node, fn, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return;
  if (Array.isArray(node)) { node.forEach((n) => walk(n, fn, depth)); return; }
  fn(node);
  for (const [k, v] of Object.entries(node)) if (k !== '@context' && typeof v === 'object') walk(v, fn, depth + 1);
}

/** Schema values (names, headlines, prices, FAQ questions) not found in the page's text. */
export function contentMismatches(entities, page) {
  const text = norm(`${page.title} ${page.h1} ${page.description} ${page.text || ''}`);
  if (text.length < 200) return []; // too little text to judge (JS-rendered page)
  const out = [];
  const seen = new Set();
  const add = (type, prop, value) => {
    const k = `${type}|${prop}|${value}`;
    if (!seen.has(k)) { seen.add(k); out.push({ type, prop, value: String(value).slice(0, 120) }); }
  };
  walk(entities, (n) => {
    const t = typesOf(n)[0];
    if (!t || SITE_LEVEL.test(t)) return;
    for (const prop of ['name', 'headline']) {
      const v = n[prop];
      if (typeof v === 'string' && !isTodo(v) && !seenOnPage(v, text)) add(t, prop, v);
    }
    if (t === 'Offer' && n.price != null && !isTodo(n.price) && !priceSeen(n.price, text)) add(t, 'price', n.price);
    if (t === 'AggregateRating' && n.ratingValue != null && !isTodo(n.ratingValue) && !text.includes(String(n.ratingValue))) add(t, 'ratingValue', n.ratingValue);
  });
  return out.slice(0, 10);
}

/** Types described more than once at the top level (two Organization blocks, etc.). */
export function duplicateTypes(entities) {
  const counts = new Map();
  for (const e of entities || []) {
    for (const t of typesOf(e)) {
      if (!SINGLETON.test(t)) continue;
      const ids = counts.get(t) || new Set();
      ids.add(e['@id'] || `anon-${ids.size}`);
      counts.set(t, ids);
    }
  }
  return [...counts].filter(([, ids]) => ids.size > 1).map(([type, ids]) => ({ type, count: ids.size }));
}

/** Plain-language reasons a person should look at this page before publishing. */
export function reviewFlags(result, page) {
  const flags = [];
  if (result.confidence === 'low' && !result.overridden) {
    flags.push({ code: 'low-confidence', message: result.pageType === 'general'
      ? "We couldn't tell what kind of page this is. Pick a page type so it gets the right schema."
      : `Probably a ${result.pageTypeLabel}, but we're not sure. Check the page type.` });
  }
  for (const d of duplicateTypes(page.schema?.entities)) {
    flags.push({ code: 'duplicate', message: `${d.type} is described ${d.count} times. Google may ignore one or both; keep a single copy.` });
  }
  const mm = contentMismatches(page.schema?.entities || [], page);
  if (mm.length) {
    flags.push({ code: 'mismatch', message: `Existing schema says things not visible on the page: ${mm.slice(0, 3).map((m) => `${m.type} ${m.prop} "${m.value}"`).join('; ')}`, items: mm });
  }
  if (olderThanClaimed(result.wayback?.date, result.published?.value) && result.published.source !== 'set by you') flags.push({ code: 'older-page', message: `The Wayback Machine already had this page on ${result.wayback.date}, before its publish date of ${result.published.value.slice(0, 10)}. The date may have been overwritten by an update.` });
  if (result.soft404) flags.push({ code: 'soft-404', message: 'The page says "not found" but the server answers OK. Google treats this as a missing page: fix the page or remove the link.' });
  if (result.movedTo) flags.push({ code: 'js-redirect', message: `JavaScript sends visitors to ${result.movedTo}. Check that page instead.` });
  if (result.noindexByHtml) flags.push({ code: 'js-noindex', message: "The page's HTML says noindex and JavaScript removes it. Google may stop at the first noindex and never index the page." });
  if (result.published?.source === 'date beside the title') flags.push({ code: 'date-guess', message: `The date ${result.published.value} sits beside the title without a label. We used it as the publish date, but it could be the update date.` });
  if (result.dateConflict) flags.push({ code: 'date-conflict', message: `This page gives different publish dates (${result.dateConflict.join(', ')}). Google wants the schema date to match the one readers see.` });
  if (result.schemaVia === 'embedded') flags.push({ code: 'js-partial', message: "This page adds its schema with JavaScript and couldn't be read fully in a browser. The list may be incomplete; check it with Google's Rich Results Test." });
  if (result.schemaVia === 'unrendered') flags.push({ code: 'js-unchecked', message: "No schema in the page's HTML, but JavaScript could still be adding some. It couldn't be fully checked in a browser." });
  if (result.canonicalMismatch) flags.push({ code: 'canonical', message: `Canonical points elsewhere (${result.canonical}). Schema usually belongs on the canonical URL.` });
  return flags;
}
