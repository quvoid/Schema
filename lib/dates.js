// Finds a page's published / modified dates from every common source and
// reports where each came from. Order = most to least trustworthy.

import { parseAttrs, openTags, stripTags } from './html.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');

/** Normalise to ISO 8601, keeping time + offset when present. */
export function toIso(v) {
  if (v == null) return '';
  const s = String(v).trim();
  if (!s) return '';
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?)?/.exec(s);
  if (m) {
    if (!m[4]) return `${m[1]}-${m[2]}-${m[3]}`;
    const off = m[7] ? (m[7] === 'Z' ? '+00:00' : m[7].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')) : '';
    return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}${off}`;
  }
  if (/^\d{10,13}$/.test(s)) { const d = new Date(Number(s) * (s.length === 10 ? 1000 : 1)); return isNaN(d) ? '' : d.toISOString().replace('.000Z', '+00:00'); }
  // "March 12, 2024", "12 March 2024", "Mar 12 2024"
  m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/.exec(s) || null;
  if (m && MONTHS[m[1].slice(0, 4).toLowerCase()] || (m && MONTHS[m[1].slice(0, 3).toLowerCase()])) {
    const mo = MONTHS[m[1].slice(0, 4).toLowerCase()] || MONTHS[m[1].slice(0, 3).toLowerCase()];
    return `${m[3]}-${pad(mo)}-${pad(m[2])}`;
  }
  m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(s);
  if (m) { const mo = MONTHS[m[2].slice(0, 4).toLowerCase()] || MONTHS[m[2].slice(0, 3).toLowerCase()]; if (mo) return `${m[3]}-${pad(mo)}-${pad(m[1])}`; }
  const d = new Date(s);
  if (!isNaN(d) && /\d{4}/.test(s)) return d.toISOString().replace('.000Z', '+00:00');
  return '';
}

const PUB_META = ['article:published_time', 'og:published_time', 'published_time', 'datepublished', 'date', 'dc.date', 'dc.date.issued', 'dcterms.created', 'dcterms.issued', 'parsely-pub-date', 'sailthru.date', 'publish-date', 'publish_date', 'pubdate', 'citation_publication_date', 'citation_date', 'cxenseparse:recs:publishtime', 'datecreated'];
const MOD_META = ['article:modified_time', 'og:updated_time', 'modified_time', 'datemodified', 'last-modified', 'dcterms.modified', 'dc.date.modified', 'revised', 'lastmod'];

export function findDates(html, page, nodes, pageUrl, emb = null) {
  const pub = []; const mod = [];
  const add = (list, v, src) => { const iso = toIso(v); if (iso) list.push({ value: iso, source: src }); };

  // 1. Structured data (main entity first, then any other node e.g. WebPage)
  const ranked = [...nodes].sort((a, b) => (/Article|Posting|Recipe|Job|Event/.test(JSON.stringify(b['@type'])) ? 1 : 0) - (/Article|Posting|Recipe|Job|Event/.test(JSON.stringify(a['@type'])) ? 1 : 0));
  for (const n of ranked) {
    const t = [].concat(n['@type']).join(',');
    // An embedded video's or image's upload date isn't the page's publish date
    // (e.g. a site-wide promo video on every blog post). Video pages read it separately.
    if (/^(VideoObject|ImageObject|MediaObject|AudioObject)$/.test(t)) continue;
    add(pub, n.datePublished || n.uploadDate || n.datePosted || n.dateCreated, `${t} schema`);
    add(mod, n.dateModified, `${t} schema`);
  }
  // 1b. The site's own app data (headless CMS)
  if (emb) { add(pub, emb.published, 'page app data (CMS)'); add(mod, emb.modified, 'page app data (CMS)'); }
  // 2. Meta tags
  for (const k of PUB_META) add(pub, page.metas[k], `<meta ${k}>`);
  for (const k of MOD_META) add(mod, page.metas[k], `<meta ${k}>`);
  // 3. Microdata / <time> elements
  add(pub, page.itemprops?.datePublished, 'itemprop datePublished');
  add(mod, page.itemprops?.dateModified, 'itemprop dateModified');
  for (const t of openTags(html, 'time')) {
    const a = parseAttrs(t);
    if (!a.datetime) continue;
    const hint = `${a.class || ''} ${a.itemprop || ''} ${'pubdate' in a ? 'pubdate' : ''}`.toLowerCase();
    if (/modif|updat/.test(hint)) add(mod, a.datetime, '<time> (updated)');
    else if (/publish|pubdate|posted|date|entry/.test(hint)) add(pub, a.datetime, '<time> (published)');
  }
  // 4. Visible text: "Published on 12 March 2024", "Updated: Mar 3, 2025"
  const text = stripTags(html.replace(/<(script|style|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')).slice(0, 200000);
  const DATE = '([A-Za-z]{3,9}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}(?:st|nd|rd|th)?\\s+[A-Za-z]{3,9}\\.?,?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})';
  // "Published on 12 March 2024", "Published Date: Apr 30, 2025", "Publish date - 2024-01-02"
  let m = new RegExp(`(?:published|publish|posted|written|released)(?:\\s+(?:on|date|at))?\\s*[:\\-–]?\\s*${DATE}`, 'i').exec(text);
  if (m) add(pub, m[1], 'page text "Published …"');
  m = new RegExp(`(?:updated|modified|last\\s+updated|revised)(?:\\s+(?:on|date|at))?\\s*[:\\-–]?\\s*${DATE}`, 'i').exec(text);
  if (m) add(mod, m[1], 'page text "Updated …"');
  // 5. Any <time datetime> in the content, then the URL (/2024/05/12/)
  if (page.times?.[0]) add(pub, page.times[0], 'first <time> on page');
  const u = /\/(20\d{2}|19\d{2})\/(\d{1,2})\/(\d{1,2})\//.exec(new URL(pageUrl).pathname);
  if (u) add(pub, `${u[1]}-${pad(u[2])}-${pad(u[3])}`, 'URL path');

  const published = pub[0] || null;
  let modified = mod[0] || null;
  if (modified && published && modified.value.slice(0, 10) < published.value.slice(0, 10)) modified = mod.find((x) => x.value.slice(0, 10) >= published.value.slice(0, 10)) || null;
  return { published, modified, candidates: { published: pub.slice(0, 6), modified: mod.slice(0, 6) } };
}
