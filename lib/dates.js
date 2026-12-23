// Finds a page's published / modified dates from every common source and
// reports where each came from. Order = most to least trustworthy:
// schema for this article → CMS data → meta tags → microdata → <time> and
// labelled text near the title → a lone date beside the title → the URL.
// A wrong date is worse than none, so anything ambiguous is left out.

import { parseAttrs, openTags, stripTags } from './html.js';

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DMY = `(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.]+(?:of\\s+)?(${MON})\\.?[\\s\\-/.,]+(\\d{4})`;
const MDY = `(${MON})\\.?[\\s\\-/]+(\\d{1,2})(?:st|nd|rd|th)?[\\s\\-/.,]+(\\d{4})`;
const NUM = '(\\d{1,2})[/.\\-](\\d{1,2})[/.\\-](\\d{4})';
const plain = (re) => re.replace(/\((?!\?)/g, '(?:');
/** Any date as people write it, without capture groups. */
const DATE = `(?:${plain(DMY)}|${plain(MDY)}|\\d{4}-\\d{2}-\\d{2}|${plain(NUM)})(?!\\d)`;
const pad = (n) => String(n).padStart(2, '0');

function ymd(y, m, d) {
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && t.getUTCMonth() === m - 1 && t.getUTCDate() === Number(d) ? `${y}-${pad(m)}-${pad(d)}` : '';
}

/**
 * Normalise to ISO 8601, keeping the day, time and offset exactly as written.
 * order: 'dmy' | 'mdy' settles dates like 05/04/2026; without it they return ''.
 */
export function toIso(v, { order } = {}) {
  if (v == null) return '';
  const s = String(v).trim();
  if (!s) return '';
  let m = /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[T ]+(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?)?/i.exec(s);
  if (m) {
    const day = ymd(Number(m[1]), Number(m[2]), Number(m[3]));
    if (!day || !m[4]) return day;
    const off = m[7] ? (/^[a-z]/i.test(m[7]) ? '+00:00' : m[7].replace(/^([+-]\d{2})(\d{2})$/, '$1:$2')) : '';
    return `${day}T${m[4]}:${m[5]}:${m[6] || '00'}${off}`;
  }
  if (/^\d{10}$|^\d{13}$/.test(s)) return new Date(Number(s) * (s.length === 10 ? 1000 : 1)).toISOString().replace(/\.\d+Z$/, '+00:00');
  const mon = (x) => MONTHS[x.slice(0, 3).toLowerCase()];
  m = new RegExp(`\\b${DMY}\\b`, 'i').exec(s);
  if (m) return ymd(Number(m[3]), mon(m[2]), Number(m[1]));
  m = new RegExp(`\\b${MDY}\\b`, 'i').exec(s);
  if (m) return ymd(Number(m[3]), mon(m[1]), Number(m[2]));
  m = new RegExp(`(?:^|\\D)${NUM}(?!\\d)`).exec(s);
  if (m) {
    const [a, b, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const o = a > 12 ? 'dmy' : b > 12 ? 'mdy' : a === b ? 'dmy' : order;
    return o === 'dmy' ? ymd(y, b, a) : o === 'mdy' ? ymd(y, a, b) : '';
  }
  return ''; // "March 2024" and the like: no day, so not a date we can use
}

/** Does this page write 05/04/2026 as day first or month first? undefined = can't tell. */
function numericOrder(text, page, pageUrl) {
  for (const m of text.matchAll(new RegExp(`(?:^|[^\\d/.\\-])${NUM}(?![\\d/.\\-])`, 'g'))) {
    if (Number(m[1]) > 12 && Number(m[2]) <= 12) return 'dmy';
    if (Number(m[2]) > 12 && Number(m[1]) <= 12) return 'mdy';
  }
  const lang = String(page.lang || '').toLowerCase();
  const tld = new URL(pageUrl).hostname.split('.').pop();
  if (/^(in|uk|au|nz|ie|za|sg|my|ae|pk|bd|lk|ng|ke|de|fr|es|it|nl|be|at|ch|pt|br|mx|ar|eu|pl|se|dk|no|fi)$/.test(tld)) return 'dmy';
  if (/^en-(in|gb|au|nz|ie|za|sg)|^(hi|de|fr|es|it|pt|nl|pl)\b/.test(lang)) return 'dmy';
  if (tld === 'us' || lang === 'en-us') return 'mdy';
  return undefined;
}

const PUB_META = ['article:published_time', 'og:published_time', 'published_time', 'datepublished', 'date', 'dc.date', 'dc.date.issued', 'dcterms.created', 'dcterms.issued', 'parsely-pub-date', 'sailthru.date', 'publish-date', 'publish_date', 'pubdate', 'citation_publication_date', 'citation_date', 'cxenseparse:recs:publishtime', 'datecreated'];
const MOD_META = ['article:modified_time', 'og:updated_time', 'modified_time', 'datemodified', 'last-modified', 'dcterms.modified', 'dc.date.modified', 'revised', 'lastmod'];

const typeOf = (n) => [].concat(n?.['@type'] || []).map((t) => String(t).replace(/^.*[/#]/, '')).join(',');
const isArticle = (n) => /Article|BlogPosting|Posting\b/.test(typeOf(n)) && !/JobPosting/.test(typeOf(n));
// Their dates describe something other than the page being published.
const NOT_THE_PAGE = /^(VideoObject|ImageObject|MediaObject|AudioObject|Review|Comment|UserReview|Organization|Corporation|Person|Product|ProductGroup|Offer|SoftwareApplication|Book|Movie)$/;

const pathOf = (u, base) => { try { return decodeURI(new URL(u, base).pathname).replace(/\/+$/, '').toLowerCase(); } catch { return null; } };

/** Article nodes about this page, not the "related posts" some templates also mark up. */
function ownArticles(nodes, pageUrl, { canonical, h1, title } = {}) {
  const all = nodes.flatMap((n) => [n, ...[].concat(n?.mainEntity || []).filter((x) => x && typeof x === 'object')]).filter(isArticle);
  const here = new Set([pathOf(pageUrl), canonical && pathOf(canonical, pageUrl)].filter((x) => x != null));
  const address = (n) => {
    const me = n.mainEntityOfPage;
    const u = [typeof me === 'string' ? me : me?.['@id'] || me?.url, n.url, n['@id']].find((x) => typeof x === 'string' && /^(https?:|\/)/.test(x));
    return u ? pathOf(u, pageUrl) : null;
  };
  // Same headline as the page = this article, even when the template got its URL wrong.
  const text = (x) => stripTags(String(x || '')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const names = [text(h1), text(title)].filter((x) => x.length > 8);
  const sameTitle = (n) => { const h = text(n.headline || n.name); return h.length > 8 && names.some((x) => x === h || x.startsWith(h) || h.startsWith(x)); };
  const match = all.filter((n) => here.has(address(n)) || sameTitle(n));
  if (match.length) return [...match, ...all.filter((n) => !match.includes(n) && address(n) == null)];
  const headlines = new Set(all.map((n) => text(n.headline || n.name)));
  return headlines.size > 1 ? all.filter((n) => address(n) == null) : all;
}

const ms = (iso) => Date.parse(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
const farApart = (a, b) => Math.abs(ms(a) - ms(b)) > 24 * 3600e3;

// ---------- what a reader sees around the title ----------
const START = '(?:^|[¶|•·,–—-])\\s*';
const GAP = '[\\s¶:|–—-]*';
const SUFFIX = '(?:\\s+(?:on|date|at|time))?';
const PUB_LABEL = `(?:first\\s+|originally\\s+)?(?:published|publish|posted|date\\s+published|publication|posted\\s+date|date)${SUFFIX}`;
const MOD_LABEL = `(?:last\\s+|recently\\s+)?(?:updated|modified|revised|update)${SUFFIX}`;
const OTHER_LABEL = /(?:updated?|modified|revised|reviewed|expir\w*|valid\w*|deadline|event|starts?|ends?|until|till|from|since|as of|effective|due|launch\w*|incorporat\w*|birth|\w+ date)(?:\s+(?:on|date|at|by))?\W*$/i;

function split(html) {
  return stripTags(html.replace(/<[^>]+>/g, (t) => ` ¶ ${/^<\/?(script|style)/i.test(t) ? t : ''}`)).replace(/(?:¶\s*)+/g, '¶ ').trim();
}

/** The text just above the title, the part under it, and the rest of the page. */
function aroundTitle(html) {
  const body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|nav|footer|svg|noscript|template|select)\b[\s\S]*?<\/\1>/gi, ' ');
  let at = -1;
  for (const m of body.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)) if (stripTags(m[1])) { at = m.index; break; }
  if (at < 0) return { above: '', title: '', below: split(body.slice(0, 6000)).slice(0, 700), near: '', rest: split(body), aboveHtml: '', belowHtml: body.slice(0, 8000) };
  const aboveHtml = body.slice(Math.max(0, at - 3000), at).replace(/^[^<]*>/, '');
  const h1End = body.indexOf('</h1>', at) + 5;
  const belowHtml = body.slice(h1End, h1End + 12000);
  const intro = belowHtml.split(/<h2\b/i)[0];
  return { above: split(aboveHtml), below: split(intro).slice(0, 900), near: split(belowHtml).slice(0, 2000), rest: split(body.slice(h1End)), aboveHtml, belowHtml };
}

function labelled(text, label) {
  const out = [];
  for (const m of text.matchAll(new RegExp(`${START}(${label})${GAP}(${DATE})`, 'gi'))) {
    // "Website last updated on …" is about the site, not this page.
    if (/\b(website|site|portal|rates?|prices?|data)\s*$/i.test(text.slice(0, m.index + m[0].search(/[a-z]/i)))) continue;
    out.push(m[2]);
  }
  return out;
}

/** A date standing alone beside the title: "31st March 2020", "By Asha Rao · Dec 1, 2026 · 5 min read". */
function lone(text) {
  const segs = text.split('¶').map((x) => x.trim()).filter(Boolean);
  const re = new RegExp(`^(?:on\\s+|\\d{1,2}:\\d{2}\\s*(?:[ap]m)?\\s*(?:[a-z]{2,4})?\\s*[|•·,–—-]\\s*|by\\s[^\\d]{2,60}?[\\s|•·,–—-]+)?(${DATE})(?:\\s*(?:at\\s+)?\\d{1,2}:\\d{2}\\s*(?:[ap]m)?(?:\\s+[a-z]{2,4})?)?\\s*(?:[|•·,–—(/-].{0,40}|\\d+\\s*min.{0,20})?$`, 'i');
  for (let i = 0; i < segs.length; i++) {
    const m = re.exec(segs[i]);
    if (m && !(segs[i - 1] && OTHER_LABEL.test(segs[i - 1]))) return m[1];
  }
  return null;
}

export function findDates(html, page, nodes, pageUrl, emb = null) {
  const pub = []; const mod = [];
  const now = Date.now();
  const around = aroundTitle(html);
  const order = numericOrder(`${around.above} ${around.near || around.below}`, page, pageUrl);
  const add = (list, v, src) => {
    const iso = toIso(v, { order });
    // Template defaults ("0001-01-01", 1970) and dates that haven't happened yet are not real.
    if (iso && ms(iso) > Date.UTC(1991, 0, 1) && ms(iso) < now + 2 * 864e5) list.push({ value: iso, source: src });
  };

  // 1. Schema. Several article blocks can disagree (some templates write the update
  // date, or the current time, as datePublished): a page can't be published after it
  // already was, so the earliest wins and its own dateModified goes with it.
  const articles = ownArticles(nodes, pageUrl, page)
    .sort((a, b) => (toIso(a.datePublished) || '9').localeCompare(toIso(b.datePublished) || '9'));
  const others = nodes.filter((n) => !isArticle(n) && !NOT_THE_PAGE.test(typeOf(n)))
    .sort((a, b) => /Recipe|Job|Event/.test(typeOf(b)) - /Recipe|Job|Event/.test(typeOf(a)));
  for (const n of [...articles, ...others]) {
    add(pub, n.datePublished || n.datePosted || n.dateCreated, `${typeOf(n)} schema`);
    add(mod, n.dateModified, `${typeOf(n)} schema`);
  }
  const declared = [...new Set(articles.map((n) => toIso(n.datePublished)).filter(Boolean))];

  // 2. The site's own app data (headless CMS), then meta tags and microdata
  if (emb) { add(pub, emb.published, 'page app data (CMS)'); add(mod, emb.modified, 'page app data (CMS)'); }
  for (const k of PUB_META) add(pub, page.metas[k], `<meta ${k}>`);
  for (const k of MOD_META) add(mod, page.metas[k], `<meta ${k}>`);
  add(pub, page.itemprops?.datePublished, 'itemprop datePublished');
  add(mod, page.itemprops?.dateModified, 'itemprop dateModified');

  // 3. Labelled text near the title, then <time> near the title
  const zones = [around.near || around.below, around.above];
  let seenPub = null;
  for (const z of zones) {
    const p = labelled(z, PUB_LABEL)[0]; const u = labelled(z, MOD_LABEL)[0];
    if (p) { add(pub, p, 'page text "Published …"'); seenPub ||= toIso(p, { order }); }
    if (u) add(mod, u, 'page text "Updated …"');
  }
  const times = (h) => [...h.matchAll(/<time\b[^>]*>/gi)].map((m) => ({ a: parseAttrs(m[0]), before: stripTags(h.slice(Math.max(0, m.index - 200), m.index)).slice(-40) }));
  let near = [...times(around.belowHtml.slice(0, 6000)), ...times(around.aboveHtml).reverse()];
  if (!near.length) { const all = openTags(html, 'time').map((t) => ({ a: parseAttrs(t), before: '' })); if (all.length === 1) near = all; }
  for (const { a, before } of near) {
    if (!a.datetime) continue;
    if (/modif|updat/i.test(`${a.class || ''} ${a.itemprop || ''}`) || /(updated|modified|revised)\W*(on)?\W*$/i.test(before)) add(mod, a.datetime, '<time> (updated)');
    else add(pub, a.datetime, '<time> (published)');
  }

  // 4. Labelled text elsewhere, only when unmistakable (one such date on the whole page)
  for (const [list, label, src] of [[pub, PUB_LABEL, 'page text "Published …"'], [mod, MOD_LABEL, 'page text "Updated …"']]) {
    if (list.length) continue;
    const all = new Set(labelled(around.rest, label).map((d) => toIso(d, { order })).filter(Boolean));
    if (all.size === 1) add(list, [...all][0], src);
  }

  // 5. A date on its own beside the title. If it equals the update date, that's what it is.
  const d = lone(around.below) || lone(around.above.split('¶').slice(-4).join('¶'));
  const beside = d && toIso(d, { order });
  if (beside && !mod.some((x) => x.value.slice(0, 10) === beside)) add(pub, beside, 'date beside the title');
  // Readers see an earlier publish date than the schema claims: the schema is stamping
  // the update date or "now". The page can't be older than its own publish date.
  const shown = pub.filter((x) => /^(page text|date beside)/.test(x.source)).sort((a, b) => a.value.localeCompare(b.value))[0];
  if (shown && /schema$/.test(pub[0].source) && ms(pub[0].value) - ms(shown.value) > 24 * 3600e3) { pub.splice(pub.indexOf(shown), 1); pub.unshift(shown); seenPub = shown.value; }
  // 6. The URL: /2024/05/12/
  const u = /\/(20\d{2}|19\d{2})\/(\d{1,2})\/(\d{1,2})\//.exec(new URL(pageUrl).pathname);
  if (u) add(pub, ymd(Number(u[1]), Number(u[2]), Number(u[3])), 'URL path');

  const published = pub[0] || null;
  let modified = mod[0] || null;
  if (modified && published && modified.value.slice(0, 10) < published.value.slice(0, 10)) modified = mod.find((x) => x.value.slice(0, 10) >= published.value.slice(0, 10)) || null;

  // Google wants the schema date to match the date readers see.
  const claims = [...declared, ...(seenPub && declared.length ? [seenPub] : [])];
  const conflict = claims.some((c) => farApart(c, claims[0])) ? [...new Set(claims.map((d) => d.slice(0, 10)))].sort() : null;
  return { published, modified, conflict, candidates: { published: pub.slice(0, 6), modified: mod.slice(0, 6) } };
}
