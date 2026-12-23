import { decode, parseAttrs, stripTags, openTags, absUrl, uniq, truncate, scripts } from './html.js';
import { normalizeType, validateEntity } from './schemaTypes.js';
import { vocabReady, vocabIssues } from './vocabCore.js';

const SOCIAL = /^https?:\/\/(www\.)?(facebook\.com|twitter\.com|x\.com|linkedin\.com\/(company|in|school)|instagram\.com|youtube\.com\/(channel|c|user|@)|youtube\.com\/@|tiktok\.com\/@|pinterest\.[a-z.]+|github\.com|threads\.net|medium\.com|wikipedia\.org|crunchbase\.com|yelp\.[a-z.]+|behance\.net|dribbble\.com)/i;
const SHARE = /(sharer|share\?|\/share|intent\/|shareArticle|pin\/create|\/dialog\/|\/plugins\/)/i;

// A social link is a profile (usable in sameAs), not a post/issue/video link.
function isProfileUrl(u) {
  const { hostname, pathname } = new URL(u);
  const segs = pathname.split('/').filter(Boolean);
  if (/github\.com|x\.com|twitter\.com|instagram\.com|threads\.net|tiktok\.com|medium\.com/.test(hostname)) return segs.length === 1;
  if (/facebook\.com/.test(hostname)) return segs.length === 1 || (segs[0] === 'pages' && segs.length <= 3);
  if (/linkedin\.com/.test(hostname)) return segs.length === 2;
  if (/youtube\.com/.test(hostname)) return segs.length <= 2 && !/^(watch|embed|shorts|playlist)$/.test(segs[0] || '');
  return segs.length <= 3;
}

// ---------------- JSON-LD / Microdata / RDFa ----------------

function parseJsonLd(raw) {
  const s = raw.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/^\s*<!--|-->\s*$/g, '').trim();
  if (!s) return { ok: false, error: 'Empty JSON-LD block' };
  try { return { ok: true, data: JSON.parse(s) }; } catch (e1) {
    try {
      const s2 = s.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001F]+/g, ' ');
      return { ok: true, data: JSON.parse(s2), lenient: true };
    } catch {
      if (/&(quot|#34|#x22);/i.test(s)) return { ok: false, error: 'the quotes are written as &quot; (HTML-escaped), so search engines can\'t read it' };
      return { ok: false, error: e1.message };
    }
  }
}

function topEntities(data) {
  const out = [];
  const visit = (node) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node['@graph'])) node['@graph'].forEach(visit);
    if (node['@type']) out.push(node);
  };
  visit(data);
  return out;
}

function allTypes(data) {
  const types = [];
  const walk = (node, depth) => {
    if (depth > 12 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach((n) => walk(n, depth + 1));
    if (node['@type']) types.push(...[].concat(node['@type']).map(normalizeType));
    for (const [k, v] of Object.entries(node)) if (k !== '@context') walk(v, depth + 1);
  };
  walk(data, 0);
  return types;
}

function extractSchema(html) {
  const blocks = [];
  const issues = [];
  const types = [];
  const topTypes = [];
  const entities = [];

  for (const m of scripts(html)) {
    const attrs = parseAttrs(`<script ${m.attrs}>`);
    if (!/application\/ld\+json/i.test(attrs.type || '')) continue;
    const parsed = parseJsonLd(m.body);
    if (!parsed.ok) {
      issues.push({ severity: 'error', type: 'JSON-LD', message: `Invalid JSON-LD: ${parsed.error}` });
      blocks.push({ ok: false });
      continue;
    }
    if (parsed.lenient) issues.push({ severity: 'warning', type: 'JSON-LD', message: 'JSON-LD has syntax errors (e.g. trailing commas) that strict parsers reject' });
    blocks.push({ ok: true });
    const tops = topEntities(parsed.data);
    for (const e of tops) {
      entities.push(e);
      topTypes.push(...[].concat(e['@type']).map(normalizeType));
      issues.push(...(vocabReady() ? vocabIssues(e) : validateEntity(e)));
    }
    types.push(...allTypes(parsed.data));
    // Validate notable nested entities (Offer inside Product, etc.)
    if (!vocabReady()) for (const e of tops) {
      for (const key of ['offers', 'aggregateRating']) {
        for (const n of [].concat(e[key] || [])) if (n && typeof n === 'object' && n['@type']) issues.push(...validateEntity(n));
      }
    }
  }

  const microdata = uniq((html.match(/<[a-z][^>]*\bitemtype\s*=[^>]*>/gi) || []).map((t) => {
    const m = /itemtype\s*=\s*["']([^"']+)["']/i.exec(t);
    return m ? m[1].split(/\s+/).map((x) => x.replace(/^https?:\/\/(www\.)?schema\.org\//i, '').replace(/\/$/, '')) : null;
  }).flat());

  const rdfa = [];
  if (/vocab\s*=\s*["']https?:\/\/schema\.org/i.test(html) || /typeof\s*=\s*["']schema:/i.test(html)) {
    for (const m of html.matchAll(/\btypeof\s*=\s*["']([^"']+)["']/gi)) {
      rdfa.push(...m[1].split(/\s+/).map(normalizeType));
    }
  }

  const all = uniq([...types, ...microdata, ...rdfa]).filter((t) => /^[A-Z][A-Za-z]+$/.test(t));
  return {
    types: all,
    topTypes: uniq([...topTypes, ...microdata, ...rdfa]),
    sources: { jsonld: blocks.length, microdata: microdata.length, rdfa: uniq(rdfa).length },
    entities,
    issues: dedupeIssues(issues),
  };
}

function dedupeIssues(issues) {
  const seen = new Set();
  return issues.filter((i) => (seen.has(i.message) ? false : seen.add(i.message)));
}

// ---------------- FAQ detection ----------------

function extractFaqs(html) {
  const out = [];
  const seen = new Set();
  const push = (q, a) => {
    q = q.trim(); a = a.trim();
    if (q.length < 8 || q.length > 300 || a.length < 15) return;
    const k = q.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ q, a: truncate(a, 1200) });
  };

  for (const m of html.matchAll(/<details\b[^>]*>([\s\S]*?)<\/details>/gi)) {
    const sm = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(m[1]);
    if (sm) push(stripTags(sm[1]), stripTags(m[1].replace(sm[0], '')));
  }

  const headRe = /<(h[2-6]|dt|button)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = headRe.exec(html))) {
    const q = stripTags(m[2]);
    if (!/\?\s*$/.test(q)) continue;
    const end = m.index + m[0].length;
    const rest = html.slice(end, end + 6000);
    const nx = rest.search(/<(h[1-6]|dt|details|button)\b/i);
    push(q, stripTags(nx < 0 ? rest : rest.slice(0, nx)));
  }
  return out.slice(0, 40);
}

// ---------------- Main extraction ----------------

/** No <h1>: use the first h2/h3 whose text also appears in the <title>. */
function headingFallback(html, title) {
  const t = (title || '').toLowerCase();
  for (const m of html.matchAll(/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/gi)) {
    const h = stripTags(m[1]);
    if (h.length >= 3 && h.length <= 90 && t.includes(h.toLowerCase())) return h;
  }
  return '';
}

export function extractPage(html, pageUrl) {
  const metas = {};
  for (const tag of openTags(html, 'meta')) {
    const a = parseAttrs(tag);
    const key = (a.property || a.name || a.itemprop || a['http-equiv'] || '').toLowerCase();
    if (key && a.content != null && !(key in metas)) metas[key] = a.content.trim();
  }

  const title = stripTags((/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '');
  const linkTags = openTags(html, 'link').map(parseAttrs);
  const canonicalRaw = linkTags.find((l) => /(^|\s)canonical(\s|$)/i.test(l.rel || ''))?.href;
  const canonical = absUrl(canonicalRaw, pageUrl);
  const icon = absUrl(
    linkTags.find((l) => /apple-touch-icon/i.test(l.rel || ''))?.href ||
    linkTags.find((l) => /(^|\s)icon(\s|$)/i.test(l.rel || ''))?.href, pageUrl);
  const lang = parseAttrs(openTags(html, 'html')[0] || '<html>').lang || metas['og:locale']?.replace('_', '-') || '';
  const bodyClass = (parseAttrs(openTags(html, 'body')[0] || '<body>').class || '').toLowerCase();

  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => stripTags(m[1])).filter(Boolean);

  // Main content: drop chrome that pollutes text analysis.
  const main = html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|footer|aside|header)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const mainText = stripTags(main);
  const wordCount = mainText ? mainText.split(/\s+/).length : 0;
  const firstParagraph = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => stripTags(m[1])).find((t) => t.length > 60) || '';

  // Links
  const links = [];
  const social = [];
  const phones = [];
  const emails = [];
  for (const tag of openTags(html, 'a')) {
    const href = (parseAttrs(tag).href || '').trim();
    if (/^tel:/i.test(href)) phones.push(decodeURIComponent(href.slice(4)).replace(/[^\d+()\-\s.]/g, '').trim());
    else if (/^mailto:/i.test(href)) emails.push(decodeURIComponent(href.slice(7).split('?')[0]).trim());
    else {
      const u = absUrl(href, pageUrl);
      if (!u) continue;
      if (SOCIAL.test(u) && !SHARE.test(u) && isProfileUrl(u)) social.push(u.replace(/\/$/, ''));
      links.push(u);
    }
  }
  const origin = new URL(pageUrl).origin;
  const host = new URL(pageUrl).hostname.replace(/^www\./, '');
  const internal = uniq(links.filter((u) => { try { return new URL(u).hostname.replace(/^www\./, '') === host; } catch { return false; } }));

  // Child links (for ItemList on listing pages)
  const basePath = new URL(pageUrl).pathname.replace(/\/$/, '');
  const mainLinks = uniq(openTags(main, 'a').map((t) => absUrl(parseAttrs(t).href, pageUrl)));
  let childLinks = mainLinks.filter((u) => {
    if (!internal.includes(u)) return false;
    const p = new URL(u).pathname.replace(/\/$/, '');
    return p.startsWith(basePath + '/') && p !== basePath &&
      !/\/(page|category|tag|author|feed)(\/|$)/.test(p.slice(basePath.length)) && !/[?#]/.test(u);
  });
  if (childLinks.length < 3) {
    childLinks = mainLinks.filter((u) => internal.includes(u) && /\/(19|20)\d{2}\/\d{1,2}\/|\/(blog|news|products?|posts?|articles?)\/[^/]+/.test(new URL(u).pathname) && u !== pageUrl);
  }

  // Images
  const imgTags = openTags(main, 'img').map(parseAttrs);
  // Real image URL: skip data: placeholders, prefer the largest srcset entry,
  // and unwrap image-CDN proxies such as Next.js /_next/image?url=…
  const unproxy = (u) => {
    if (!u) return u;
    const m = /[?&]url=([^&]+)/.exec(u);
    if (m && /\/_next\/image|\/_vercel\/image|\/cdn-cgi\/image|\/_ipx\//.test(u)) { try { return decodeURIComponent(m[1]); } catch { return u; } }
    return u;
  };
  const imgSrc = (a) => {
    const set = (a.srcset || a['data-srcset'] || '').split(',').map((x) => x.trim().split(/\s+/)[0]).filter(Boolean);
    const raw = a.src && !/^data:/.test(a.src) ? a.src : (a['data-src'] || a['data-lazy-src'] || set.at(-1));
    return unproxy(set.length && /^data:/.test(a.src || 'data:') ? set.at(-1) : raw);
  };
  const allImgs = openTags(html, 'img').map(parseAttrs);
  const logoImg = allImgs.find((a) => /logo/i.test(`${a.class || ''} ${a.id || ''} ${a.alt || ''} ${a.src || ''}`) && imgSrc(a));
  const logo = logoImg ? absUrl(imgSrc(logoImg), pageUrl) : null;
  const ICONISH = /logo|icon|avatar|sprite|pixel|spacer|badge|search|menu|hamburger|humburger|arrow|close|cart|flag|social|placeholder|loader|\.svg(\?|$)/i;
  const pageWords = (title || '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const contentImage = imgTags.map((a, i) => ({ a, i, src: absUrl(imgSrc(a), pageUrl) }))
    .filter(({ a, src }) => src && !/^data:/.test(src) && !ICONISH.test(`${src} ${a.class || ''} ${a.alt || ''}`) &&
      !(Number(a.width) > 0 && Number(a.width) < 100))
    .map((x) => ({ ...x, score: (pageWords.some((w) => (x.a.alt || '').toLowerCase().includes(w)) ? 10 : 0) + (/\.(jpe?g|webp|png|avif)(\?|$)/i.test(x.src) ? 2 : 0) - x.i * 0.01 }))
    .sort((p, q) => q.score - p.score)[0]?.src || null;

  // Itemprop values (microdata product details etc.)
  const itemprops = {};
  for (const t of html.match(/<[a-z][^>]*\bitemprop\s*=[^>]*>/gi) || []) {
    const a = parseAttrs(t);
    const val = a.content ?? a.value ?? a.datetime ?? a.href ?? a.src;
    if (a.itemprop && val && !(a.itemprop in itemprops)) itemprops[a.itemprop] = val;
  }

  // Videos
  const videos = [];
  for (const m of html.matchAll(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|shorts\/)|youtu\.be\/)([\w-]{11})/gi)) {
    if (/<iframe|lite-youtube|data-src|embed/i.test(html.slice(Math.max(0, m.index - 300), m.index))) videos.push({ provider: 'youtube', id: m[1] });
  }
  for (const m of html.matchAll(/<lite-youtube\b[^>]*videoid=["']([\w-]{11})["']/gi)) videos.push({ provider: 'youtube', id: m[1] });
  for (const m of html.matchAll(/player\.vimeo\.com\/video\/(\d+)/gi)) videos.push({ provider: 'vimeo', id: m[1] });
  for (const m of main.matchAll(/<(?:video|source)\b[^>]*\ssrc=["']([^"']+\.(?:mp4|webm|m3u8)[^"']*)["']/gi)) videos.push({ provider: 'file', src: absUrl(m[1], pageUrl) });
  const uniqVideos = [];
  const vSeen = new Set();
  for (const v of videos) { const k = v.id || v.src; if (!vSeen.has(k)) { vSeen.add(k); uniqVideos.push(v); } }

  const times = openTags(main, 'time').map((t) => parseAttrs(t).datetime).filter(Boolean);
  const addressHtml = (/<address\b[^>]*>([\s\S]*?)<\/address>/i.exec(html) || [])[1];
  const address = addressHtml ? truncate(stripTags(addressHtml), 300) : null;

  const lowerHtml = html.toLowerCase();
  const priceSignals = !!(metas['product:price:amount'] || metas['og:price:amount'] || itemprops.price ||
    /class=["'][^"']*\bprice\b[^"']*["'][^>]*>\s*(<[^>]+>\s*)*[^<]{0,6}[$€£₹¥]\s?\d/i.test(html));
  const cartSignals = /add[\s_-]?to[\s_-]?(cart|bag|basket)|buy[\s_-]now|name=["']add-to-cart["']/i.test(html);
  const ratingMatch = /([0-5](?:\.\d)?)\s*(?:out of|\/)\s*5\s*(?:stars?)?/i.exec(mainText);

  const schema = extractSchema(html);
  const faqs = extractFaqs(main);

  return {
    url: pageUrl,
    origin,
    title,
    metas,
    description: metas.description || metas['og:description'] || metas['twitter:description'] || '',
    canonical,
    lang,
    bodyClass,
    h1: h1s[0] || headingFallback(html, title),
    h1Count: h1s.length,
    ogType: (metas['og:type'] || '').toLowerCase(),
    ogImage: absUrl(metas['og:image'] || metas['og:image:url'] || metas['twitter:image'], pageUrl),
    siteName: metas['og:site_name'] || metas['application-name'] || '',
    published: metas['article:published_time'] || metas['datepublished'] || itemprops.datePublished || metas['date'] || null,
    modified: metas['article:modified_time'] || metas['og:updated_time'] || itemprops.dateModified || null,
    author: [metas.author, metas['article:author'], itemprops.author].find((x) => x && !/^[_@#]/.test(x)) || null, // twitter:creator is a handle, not a name
    robots: (metas.robots || '').toLowerCase(),
    noindex: /noindex/.test(metas.robots || '') || /noindex/.test(metas.googlebot || ''),
    firstParagraph,
    wordCount,
    text: mainText.slice(0, 150000),
    logo,
    logoAlt: logoImg && /^[\w&' .-]{2,40}$/.test(logoImg.alt || '') ? logoImg.alt.trim().replace(/\b\w/g, (c) => c.toUpperCase()) : '',
    icon,
    contentImage,
    social: uniq(social).slice(0, 12),
    phones: uniq(phones).slice(0, 5),
    emails: uniq(emails).slice(0, 5),
    address,
    localSignals: !!address || /opening hours|business hours|get directions|google\.com\/maps|maps\.google/i.test(lowerHtml),
    hasBreadcrumbUi: /(class|id|aria-label)=["'][^"']*breadcrumb/i.test(html),
    hasForm: /<form\b/i.test(main),
    priceSignals,
    cartSignals,
    rating: ratingMatch ? Number(ratingMatch[1]) : null,
    itemprops,
    times,
    videos: uniqVideos.slice(0, 10),
    faqs,
    childLinks: childLinks.slice(0, 50),
    schema,
  };
}

/** Facts about the site, derived from the homepage, reused on every page. */
export function siteProfile(home, origin) {
  const ents = home?.schema?.entities || [];
  const flat = ents.flatMap((e) => [e, ...[].concat(e.publisher || [])]);
  const org = flat.find((e) => [].concat(e['@type'] || []).some((t) => /Organization|Corporation|LocalBusiness|Store|Business/.test(t)) && e.name);
  const site = ents.find((e) => [].concat(e['@type'] || []).includes('WebSite') && e.name);
  let name = home?.siteName || org?.name || site?.name;
  if (!name && home?.title) {
    const parts = home.title.split(/\s+[|\-–—:·•]\s+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 1) name = parts.reduce((a, b) => (b.length < a.length ? b : a));
    else if (parts[0] && parts[0].split(/\s+/).length <= 4) name = parts[0];
  }
  // A marketing tagline isn't a name: try the logo's alt text, then the domain.
  if (!name && home?.logoAlt) name = home.logoAlt.replace(/\s*logo\s*/i, '').trim();
  if (!name) {
    const label = new URL(origin).hostname.replace(/^www\./, '').split('.')[0];
    name = label.charAt(0).toUpperCase() + label.slice(1);
  }
  const orgLogo = org?.logo && (typeof org.logo === 'string' ? org.logo : org.logo.url || org.logo['@id']);
  const sameAs = uniq([...[].concat(org?.sameAs || []), ...(home?.social || [])]).slice(0, 12);
  return {
    origin,
    name: decode(String(name)).trim(),
    logo: orgLogo || home?.logo || home?.icon || null,
    sameAs,
    telephone: home?.phones?.[0] || null,
    email: home?.emails?.[0] || null,
    address: home?.address || null,
    description: home?.description || '',
    lang: home?.lang || '',
    image: home?.ogImage || null,
  };
}
