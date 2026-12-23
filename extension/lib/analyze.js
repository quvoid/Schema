// Fetch one URL and pre-fill the generator form for every schema type.
// Priority per field: what the site already declares in its structured data,
// then on-page signals (meta, Open Graph, microdata, visible content).
// Nothing is invented: if a value can't be found the field is left blank.

import { extractPage, siteProfile } from './extract.js';
import { classify } from './classify.js';
import { extractBlocks } from './structured.js';
import { validateBlocks } from './vocabCore.js';
import { normalizeType, FAMILY } from './schemaTypes.js';
import { stripTags, parseAttrs, openTags, absUrl, uniq, truncate } from './html.js';
import { breadcrumbs, cleanTitle, isoDate } from './generate.js';
import { embeddedProducts, embeddedArticle } from './embedded.js';
import { findDates, toIso } from './dates.js';

// page type (classifier) -> generator type
const GEN_FOR_PAGE = {
  home: 'organization', about: 'organization', contact: 'localbusiness', blog_post: 'article', case_study: 'article',
  product: 'product', faq: 'faq', profile: 'person', event: 'event', job: 'job', location: 'localbusiness',
  recipe: 'recipe', video: 'video', listing: 'breadcrumb', product_category: 'breadcrumb', service: 'organization',
  course: 'article', pricing: 'product', legal: 'website', page: 'breadcrumb',
};

const str = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return str(v[0]);
  if (typeof v === 'object') return str(v.name ?? v.url ?? v['@id'] ?? v['@value'] ?? v.text ?? '');
  return String(v).trim();
};
const url = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return url(v[0]);
  if (typeof v === 'object') return url(v.url ?? v.contentUrl ?? v['@id'] ?? '');
  return String(v).trim();
};
const list = (v) => [].concat(v ?? []).map((x) => (typeof x === 'object' ? url(x) || str(x) : String(x).trim())).filter(Boolean);
const enumVal = (v) => str(v).replace(/^https?:\/\/schema\.org\//i, '');
const minutes = (iso) => {
  const m = /^PT?(?:(\d+)H)?(?:(\d+)M)?/i.exec(str(iso));
  return m ? String((Number(m[1] || 0) * 60) + Number(m[2] || 0) || '') : '';
};

/** Every typed node anywhere in the page's structured data. */
function allNodes(blocks) {
  const out = [];
  const walk = (n, d) => {
    if (d > 20 || !n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, d + 1));
    if (n['@type']) out.push(n);
    for (const [k, v] of Object.entries(n)) if (k !== '@context') walk(v, d + 1);
  };
  for (const b of blocks) if (b.data) walk(b.data, 0);
  // resolve @id references so { "@id": "#org" } lookups work
  return out;
}

function finder(nodes) {
  const byId = new Map(nodes.filter((n) => n['@id']).map((n) => [n['@id'], n]));
  const deref = (v) => (v && typeof v === 'object' && !Array.isArray(v) && v['@id'] && !v['@type'] ? byId.get(v['@id']) || v : v);
  const find = (...fams) => {
    const accepted = fams.flatMap((f) => FAMILY[f] || [f]);
    return nodes.find((n) => [].concat(n['@type']).map(normalizeType).some((t) => accepted.includes(t))) || null;
  };
  return { find, deref };
}

function addressParts(a) {
  if (!a || typeof a !== 'object') return { street: str(a) };
  return {
    street: str(a.streetAddress), city: str(a.addressLocality), region: str(a.addressRegion),
    zip: str(a.postalCode), country: str(a.addressCountry),
  };
}

function geoFromHtml(html) {
  const m = /google\.[a-z.]+\/maps[^"'\s]*?[@=](-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/i.exec(html) ||
    /maps[^"'\s]*?[?&](?:q|ll|center)=(-?\d{1,2}\.\d{3,})(?:,|%2C)\s*(-?\d{1,3}\.\d{3,})/i.exec(html);
  return m ? { lat: m[1], lng: m[2] } : {};
}

function listItemsByClass(html, re) {
  const out = [];
  for (const m of html.matchAll(/<(ul|ol|div)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    if (!re.test(parseAttrs(`<x ${m[2]}>`).class || '')) continue;
    for (const li of m[3].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const t = stripTags(li[1]);
      if (t) out.push(truncate(t, 400));
    }
    if (out.length) break;
  }
  return out;
}

function htmlBreadcrumbs(html, pageUrl) {
  const m = /<(nav|ol|ul|div)\b[^>]*(?:class|id|aria-label)=["'][^"']*breadcrumb[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i.exec(html);
  if (!m) return [];
  const out = [];
  for (const a of m[2].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = absUrl(parseAttrs(`<a ${a[1]}>`).href, pageUrl);
    const name = stripTags(a[2]);
    if (href && name) out.push({ name, url: href });
  }
  return out;
}

function searchForm(html, pageUrl) {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const fa = parseAttrs(`<form ${m[1]}>`);
    const isSearch = /search/i.test(`${fa.role || ''} ${fa.class || ''} ${fa.id || ''} ${fa.action || ''}`) || /type=["']search["']/i.test(m[2]);
    if (!isSearch) continue;
    const input = openTags(m[2], 'input').map(parseAttrs).find((i) => i.name && !/hidden|submit/i.test(i.type || ''));
    if (!input) continue;
    const action = absUrl(fa.action || '/', pageUrl) || new URL(pageUrl).origin + '/';
    const u = new URL(action);
    return `${u.origin}${u.pathname}?${input.name}=`;
  }
  return '';
}

function orderedSteps(html) {
  const m = /<ol\b[^>]*>([\s\S]*?)<\/ol>/i.exec(html);
  if (!m) return [];
  return [...m[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((x) => stripTags(x[1])).filter((t) => t.length > 10).slice(0, 30).map((text) => ({ name: '', text: truncate(text, 500), url: '', image: '' }));
}

function priceFromText(text) {
  const m = /([$€£₹¥])\s?(\d{1,3}(?:[,\s]\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/.exec(text);
  if (!m) return {};
  const cur = { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', '¥': 'JPY' }[m[1]];
  return { price: m[2].replace(/[,\s]/g, ''), currency: cur };
}

/** A named byline: meta author, rel=author, byline/author elements, "By Name" text, app data. */
export function bylineFromHtml(html, pageUrl, page, embArt) {
  const LABEL = /^(?:about\s+the\s+)?(?:written\s+by|posted\s+by|published\s+by|authored\s+by|author|by)\s*:?\s+/i;
  const clean = (t) => { let x = stripTags(t); while (LABEL.test(x)) x = x.replace(LABEL, ''); return x.replace(/\s*[|,·•].*$/, '').trim(); };
  const ok = (t) => t && t.length >= 3 && t.length <= 60 && /[a-z]/i.test(t) && !/^[_@#]|^https?:|\.(com|in|org|net|io|co)$/i.test(t)
    && !/^(admin|administrator|team|staff|guest|unknown|share|follow|editor|author)$/i.test(t) && t.split(/\s+/).length <= 6;
  const full = (t) => ok(t) && /\s/.test(t); // page elements: a single word is more often a label than a name
  const site = String(page.siteName || '').toLowerCase();
  const isSite = (t) => t.toLowerCase() === site || t.toLowerCase() === new URL(pageUrl).hostname.replace(/^www\./, '').split('.')[0];
  const meta = ok(page.author) ? { name: clean(page.author), source: '<meta name="author">' } : null;
  if (meta && !isSite(meta.name)) return meta;
  let m = /<a\b([^>]*\brel=["'][^"']*\bauthor\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/i.exec(html);
  if (m && ok(clean(m[2]))) return { name: clean(m[2]), url: absUrl(parseAttrs(`<a ${m[1]}>`).href, pageUrl) || '', source: 'rel="author" link' };
  for (const mm of html.matchAll(/<(a|span|div|p)\b([^>]*(?:class|itemprop|data-testid)=["'][^"']*\b(?:author|byline|writer)[^"']*["'][^>]*)>([\s\S]{0,400}?)<\/\1>/gi)) {
    const t = clean(mm[3]);
    if (full(t)) return { name: t, url: mm[1] === 'a' ? absUrl(parseAttrs(`<a ${mm[2]}>`).href, pageUrl) || '' : '', source: 'byline element' };
  }
  // ¶ marks block boundaries so a name can't run on into the next paragraph.
  m = /(?:^|[\s>|¶])(?:By|Written [Bb]y|Published [Bb]y|Posted [Bb]y|Authored [Bb]y|Author(?=\s*:))[\s:¶]+([A-Z][\w.'&-]+(?:\s+[A-Z][\w.'&-]+){0,4})\b/.exec(stripTags(html.slice(0, 300000).replace(/<\/(p|div|li|h[1-6]|td|section|article|span)>|<br\s*\/?>/gi, ' ¶ $&')));
  if (m && full(m[1])) return { name: m[1], source: '"By …" in page text' };
  // A link to an author page close to the title.
  const at = html.search(/<h1\b/i);
  if (at >= 0) for (const mm of html.slice(Math.max(0, at - 2000), at + 6000).matchAll(/<a\b([^>]*\bhref=["'][^"']*\/authors?\/[^"']+["'][^>]*)>([\s\S]{0,300}?)<\/a>/gi)) {
    if (full(clean(mm[2]))) return { name: clean(mm[2]), url: absUrl(parseAttrs(`<a ${mm[1]}>`).href, pageUrl) || '', source: 'author page link' };
  }
  if (ok(embArt?.author)) return { name: embArt.author, source: 'page app data (CMS)' };
  return meta; // only the site's own name: credited as an organization
}

const ORG_BYLINE = /\b(team|desk|editorial|staff|newsroom|bureau)\b/i;

/** Dates and author for a page, from every source: schema, meta tags, CMS data, visible text. */
export function articleFacts(html, pageUrl, page, siteName = page.siteName || '') {
  const nodes = page.schema?.entities || [];
  const embArt = embeddedArticle(html, pageUrl, page.h1 || page.title);
  const dates = findDates(html, page, nodes, pageUrl, embArt);
  const declared = nodes.filter((n) => /Article|BlogPosting/.test(JSON.stringify(n['@type']))).flatMap((n) => [].concat(n.author || []))
    .find((a) => (typeof a === 'string' ? a : a?.name));
  const by = declared ? { name: typeof declared === 'string' ? declared : String(declared.name), url: typeof declared.url === 'string' ? declared.url : '' } : bylineFromHtml(html, pageUrl, page, embArt);
  const org = by && (/Organization/.test(JSON.stringify(declared?.['@type'] || '')) || ORG_BYLINE.test(by.name) || (siteName && by.name.toLowerCase().includes(siteName.toLowerCase())));
  return {
    published: dates.published, modified: dates.modified, dateConflict: dates.conflict,
    byline: by ? { type: org ? 'Organization' : 'Person', name: by.name, url: by.url || '' } : null,
  };
}

/** Pure analysis of a page's HTML (used by the server and the extension). */
export function analyzeHtml(html, finalUrl, homeHtml = null, homeUrl = null) {
  const res = { url: finalUrl };
  const page = extractPage(html, res.url);
  const isHome = new URL(res.url).pathname.replace(/\/$/, '') === '';
  const homePage = isHome ? page : (homeHtml ? extractPage(homeHtml, homeUrl || page.origin + '/') : null);
  const site = siteProfile(homePage, page.origin);
  const cls = classify(page, res.url);
  const blocks = extractBlocks(html);
  const validation = validateBlocks(blocks);
  const nodes = allNodes(blocks);
  const { find, deref } = finder(nodes);
  const pageUrl = page.canonical && new URL(page.canonical).origin === page.origin ? page.canonical : res.url;
  const siteName = site.name;
  const title = truncate((page.h1 && page.h1.length <= 110 ? page.h1 : '') || cleanTitle(page.title, siteName), 150);
  const titleWords = new Set((page.h1 || page.title || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const overlap = (page.description || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => titleWords.has(w)).length;
  // A meta description shared with the homepage, or unrelated to the headline, is a site-wide default.
  const siteWideDesc = !isHome && !!page.description && ((homePage?.description && page.description === homePage.description) || (titleWords.size >= 3 && overlap < 2));
  const description = truncate((siteWideDesc ? '' : page.description) || page.firstParagraph || page.description || '', 300);
  const images = uniq([page.ogImage, page.contentImage]);
  const ip = page.itemprops || {};
  const geo = geoFromHtml(html);
  const values = {};
  const embArt = embeddedArticle(html, res.url, title);
  const dates = findDates(html, page, nodes, res.url, embArt);
  const PUB = dates.published?.value || ''; const MOD = dates.modified?.value || '';

  // ---------- Organization ----------
  {
    const o = find('Organization') || {};
    const org = { ...o, ...(deref(o) || {}) };
    const cp = [].concat(org.contactPoint || [])[0] || {};
    const t = [].concat(org['@type'] || []).map(normalizeType)[0];
    values.organization = {
      orgType: t && FAMILY.Organization.includes(t) ? t : 'Organization',
      name: str(org.name) || siteName,
      alternateName: str(org.alternateName),
      url: url(org.url) || page.origin + '/',
      logo: url(org.logo) || site.logo || '',
      description: str(org.description) || site.description || '',
      sameAs: uniq([...list(org.sameAs), ...site.sameAs]),
      telephone: str(cp.telephone) || str(org.telephone) || site.telephone || '',
      email: str(cp.email) || str(org.email) || site.email || '',
      contactType: str(cp.contactType) || ((site.telephone || site.email) ? 'customer service' : ''),
    };
  }

  // ---------- Website ----------
  {
    const w = find('WebSite') || {};
    const sa = [].concat(w.potentialAction || [])[0];
    const tgt = sa ? url(sa.target?.urlTemplate ? sa.target.urlTemplate : sa.target) : '';
    const fromForm = searchForm(homePage === page ? html : html, res.url);
    const [searchUrl, searchSuffix] = tgt ? tgt.split(/\{search_term_string\}/) : [fromForm, ''];
    values.website = {
      name: str(w.name) || siteName,
      alternateName: str(w.alternateName),
      url: url(w.url) || page.origin + '/',
      searchUrl: searchUrl || '',
      searchSuffix: searchSuffix || '',
    };
  }

  // ---------- Breadcrumb ----------
  {
    const b = find('BreadcrumbList');
    let crumbs = [];
    if (b) {
      crumbs = [].concat(b.itemListElement || []).sort((x, y) => Number(x.position) - Number(y.position))
        .map((li) => ({ name: str(li.name) || str(li.item), url: url(li.item) || url(li['@id']) }));
    }
    if (!crumbs.length) {
      const ui = htmlBreadcrumbs(html, res.url);
      if (ui.length) crumbs = [...ui, ...(ui.at(-1)?.url === pageUrl ? [] : [{ name: title, url: pageUrl }])];
    }
    if (!crumbs.length) crumbs = breadcrumbs(pageUrl, title, siteName).itemListElement.map((li) => ({ name: li.name, url: li.item }));
    values.breadcrumb = { crumbs };
  }

  // ---------- Article ----------
  {
    const a = find('Article') || {};
    const author = deref([].concat(a.author || [])[0]) || {};
    const pub = deref([].concat(a.publisher || [])[0]) || {};
    const at = [].concat(a['@type'] || []).map(normalizeType)[0];
    values.article = {
      articleType: ['NewsArticle', 'BlogPosting', 'Article'].includes(at) ? at : (cls.type === 'blog_post' ? 'BlogPosting' : 'Article'),
      url: url(a.url) || url(a.mainEntityOfPage) || pageUrl,
      headline: truncate(str(a.headline) || str(a.name) || title, 110),
      images: uniq([...list(a.image), ...(embArt?.images?.length ? embArt.images : images)]).slice(0, 10),
      description: str(a.description) || ((siteWideDesc || !page.description) && embArt?.description) || description,
      ...(() => {
        const declared = str(author.name) || str(a.author);
        const found = declared ? { name: declared, url: url(author.url), source: 'Article schema' } : bylineFromHtml(html, res.url, page, embArt);
        // A team/desk byline ("Team Mirae Asset Sharekhan", "Editorial Desk") is an organisation, not a person.
        const orgByline = found && (ORG_BYLINE.test(found.name) || (siteName && found.name.toLowerCase().includes(siteName.toLowerCase())));
        if (found) return { authorType: [].concat(author['@type'] || []).map(normalizeType)[0] === 'Organization' || orgByline ? 'Organization' : 'Person', authorName: found.name, authorUrl: found.url || '', authorSource: found.source };
        // No named writer anywhere: Google's guidance is to credit the publishing organization.
        return { authorType: 'Organization', authorName: values.organization.name || siteName, authorUrl: page.origin + '/', authorSource: 'no byline on the page, so the publisher is credited as author' };
      })(),
      publisherName: str(pub.name) || siteName,
      publisherLogo: url(pub.logo) || site.logo || '',
      datePublished: PUB || toIso(str(a.datePublished)),
      dateModified: MOD || toIso(str(a.dateModified)),
    };
  }

  // ---------- Product ----------
  {
    const p = find('Product') || {};
    const pg = find('ProductGroup');
    const offer = deref([].concat(p.offers || [])[0]) || {};
    const rating = deref(p.aggregateRating) || {};
    const metaPrice = page.metas['product:price:amount'] || page.metas['og:price:amount'] || ip.price;
    const textPrice = priceFromText(stripTags(html.slice(0, 400000)));
    const isAgg = /AggregateOffer/.test(JSON.stringify(offer['@type'] || ''));
    const emb = embeddedProducts(html, res.url, title);
    const variants = pg ? [].concat(pg.hasVariant || []).map(deref).map((v) => ({ name: str(v.name), image: url(v.image), sku: str(v.sku), url: url(v.url) }))
      : emb.variants.map((v) => ({ name: v.name, image: v.images[0] || '', sku: v.sku, url: '' }));
    const brand = str(p.brand) || page.metas['product:brand'] || ip.brand || emb.main?.brand || emb.variants.find((v) => v.brand)?.brand || '';
    const productImages = uniq([...list(p.image), ...(emb.main?.images || []), ...images, ...variants.map((v) => v.image)]).slice(0, 4);
    values.product = {
      productType: variants.length >= 2 ? 'ProductGroup' : 'Product',
      name: str(p.name) || str(pg?.name) || emb.main?.name || title,
      images: productImages,
      description: str(p.description) || emb.main?.description || description,
      brand: brand || (variants.length ? title : ''),
      manufacturer: str(deref(p.manufacturer)) || values.organization.name || '',
      sku: str(p.sku) || ip.sku || emb.main?.sku || '',
      gtin: str(p.gtin13 || p.gtin || p.gtin12 || p.gtin8 || p.gtin14) || ip.gtin13 || emb.main?.gtin || '',
      mpn: str(p.mpn) || ip.mpn || '',
      variants,
      offerType: isAgg ? 'AggregateOffer' : 'Offer',
      offerUrl: url(offer.url) || pageUrl,
      currency: str(offer.priceCurrency) || page.metas['product:price:currency'] || page.metas['og:price:currency'] || ip.priceCurrency || (page.priceSignals ? textPrice.currency : '') || '',
      price: str(offer.price) || metaPrice || (page.priceSignals ? textPrice.price : '') || '',
      lowPrice: str(offer.lowPrice), highPrice: str(offer.highPrice), offerCount: str(offer.offerCount),
      priceValidUntil: str(offer.priceValidUntil),
      availability: enumVal(offer.availability) || (/out of stock|sold out/i.test(page.metas['product:availability'] || ip.availability || '') ? 'OutOfStock' : (page.cartSignals ? 'InStock' : '')),
      condition: enumVal(offer.itemCondition) || (page.metas['product:condition'] ? 'NewCondition' : ''),
      ratingValue: str(rating.ratingValue) || (page.rating ? String(page.rating) : ''),
      ratingCount: str(rating.ratingCount || rating.reviewCount),
      bestRating: str(rating.bestRating), worstRating: str(rating.worstRating),
    };
  }

  // ---------- Local business ----------
  {
    const lb = find('LocalBusiness') || {};
    const o = values.organization;
    const addr = addressParts(deref(lb.address));
    const g = deref(lb.geo) || {};
    const lt = [].concat(lb['@type'] || []).map(normalizeType)[0];
    const hours = [].concat(lb.openingHours || []).map(str);
    for (const s of [].concat(lb.openingHoursSpecification || [])) {
      const days = [].concat(s.dayOfWeek || []).map((d) => enumVal(d).slice(0, 2)).join(',');
      if (s.opens) hours.push(`${days} ${str(s.opens).slice(0, 5)}-${str(s.closes).slice(0, 5)}`);
    }
    values.localbusiness = {
      businessType: lt && FAMILY.LocalBusiness.includes(lt) ? lt : 'LocalBusiness',
      name: str(lb.name) || o.name,
      image: url(lb.image) || images[0] || o.logo || '',
      id: lb['@id'] && /^https?:/.test(lb['@id']) ? lb['@id'] : `${page.origin}/#localbusiness`,
      url: url(lb.url) || pageUrl,
      telephone: str(lb.telephone) || page.phones[0] || o.telephone,
      priceRange: str(lb.priceRange),
      menu: url(lb.hasMenu || lb.menu),
      cuisine: list(lb.servesCuisine).join(', '),
      street: addr.street || (!lb.address && page.address ? page.address : ''),
      city: addr.city || '', region: addr.region || '', zip: addr.zip || '', country: addr.country || '',
      lat: str(g.latitude) || geo.lat || '', lng: str(g.longitude) || geo.lng || '',
      hours: hours.join('\n'),
      sameAs: uniq([...list(lb.sameAs), ...o.sameAs]),
    };
  }

  // ---------- Person ----------
  {
    const pr = find('Person') || {};
    const works = deref(pr.worksFor) || {};
    values.person = {
      name: str(pr.name) || (cls.type === 'profile' ? title : page.author || ''),
      url: url(pr.url) || (cls.type === 'profile' ? pageUrl : ''),
      image: url(pr.image) || (cls.type === 'profile' ? images[0] || '' : ''),
      sameAs: list(pr.sameAs).length ? list(pr.sameAs) : (cls.type === 'profile' ? page.social : []),
      jobTitle: str(pr.jobTitle),
      worksFor: str(works.name) || str(pr.worksFor) || (cls.type === 'profile' ? siteName : ''),
      description: str(pr.description) || (cls.type === 'profile' ? description : ''),
    };
  }

  // ---------- FAQ ----------
  {
    const f = find('FAQPage');
    let faq = [];
    if (f) faq = [].concat(f.mainEntity || []).map((q) => ({ q: str(q.name), a: stripTags(str(q.acceptedAnswer?.text ?? q.acceptedAnswer)) })).filter((x) => x.q);
    if (!faq.length) faq = page.faqs.map(({ q, a }) => ({ q, a }));
    values.faq = { faq };
  }

  // ---------- HowTo ----------
  {
    const h = find('HowTo') || {};
    let steps = [].concat(h.step || []).flatMap((s) => (s.itemListElement ? [].concat(s.itemListElement) : [s]))
      .map((s) => ({ name: str(s.name), text: str(s.text) || str(s), url: url(s.url), image: url(s.image) }));
    if (!steps.length) steps = orderedSteps(html.replace(/<(nav|footer|header|aside)\b[\s\S]*?<\/\1>/gi, ''));
    const cost = deref(h.estimatedCost) || {};
    values.howto = {
      name: str(h.name) || title,
      description: str(h.description) || description,
      totalTime: minutes(h.totalTime),
      estimatedCost: str(cost.value ?? h.estimatedCost), currency: str(cost.currency),
      image: url(h.image) || images[0] || '',
      steps,
    };
  }

  // ---------- Recipe ----------
  {
    const r = find('Recipe') || {};
    const rating = deref(r.aggregateRating) || {};
    const nut = deref(r.nutrition) || {};
    let instructions = [].concat(r.recipeInstructions || []).flatMap((s) => (s.itemListElement ? [].concat(s.itemListElement) : [s])).map((s) => stripTags(str(s.text ?? s))).filter(Boolean);
    if (!instructions.length) instructions = listItemsByClass(html, /instruction|direction|method|step/i);
    let ingredients = list(r.recipeIngredient || r.ingredients);
    if (!ingredients.length) ingredients = listItemsByClass(html, /ingredient/i);
    const author = deref([].concat(r.author || [])[0]);
    values.recipe = {
      name: str(r.name) || title,
      keywords: list(r.keywords).join(', '),
      description: str(r.description) || description,
      images: uniq([...list(r.image), ...images]).slice(0, 4),
      author: str(author) || page.author || '',
      datePublished: toIso(str(r.datePublished)) || PUB,
      prepTime: minutes(r.prepTime), cookTime: minutes(r.cookTime),
      category: list(r.recipeCategory).join(', '), cuisine: list(r.recipeCuisine).join(', '),
      yield: str(r.recipeYield), calories: str(nut.calories).replace(/[^\d.]/g, ''),
      ingredients, instructions,
      videoUrl: url(r.video),
      ratingValue: str(rating.ratingValue), ratingCount: str(rating.ratingCount || rating.reviewCount),
    };
  }

  // ---------- Video ----------
  {
    const v = find('VideoObject') || {};
    const first = page.videos[0];
    const embed = first?.provider === 'youtube' ? `https://www.youtube.com/embed/${first.id}` : first?.provider === 'vimeo' ? `https://player.vimeo.com/video/${first.id}` : '';
    const thumb = first?.provider === 'youtube' ? `https://i.ytimg.com/vi/${first.id}/maxresdefault.jpg` : '';
    const dm = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i.exec(str(v.duration)) || [];
    values.video = {
      name: str(v.name) || title,
      description: str(v.description) || description,
      thumbnails: uniq([...list(v.thumbnailUrl), thumb, page.ogImage]).slice(0, 3),
      uploadDate: toIso(str(v.uploadDate)) || PUB,
      durationMin: dm.length ? String(Number(dm[1] || 0) * 60 + Number(dm[2] || 0)) : '',
      durationSec: dm[3] || '',
      contentUrl: url(v.contentUrl) || (first?.provider === 'file' ? first.src : ''),
      embedUrl: url(v.embedUrl) || embed,
    };
  }

  // ---------- Event ----------
  {
    const e = find('Event') || {};
    const loc = deref([].concat(e.location || [])[0]) || {};
    const addr = addressParts(deref(loc.address));
    const perf = deref([].concat(e.performer || [])[0]) || {};
    const offer = deref([].concat(e.offers || [])[0]) || {};
    const isVirtual = /VirtualLocation/.test(JSON.stringify(loc['@type'] || ''));
    values.event = {
      name: str(e.name) || title,
      image: url(e.image) || images[0] || '',
      description: str(e.description) || description,
      startDate: str(e.startDate) || page.times[0] || '',
      endDate: str(e.endDate) || page.times[1] || '',
      eventStatus: enumVal(e.eventStatus) || 'EventScheduled',
      attendanceMode: enumVal(e.eventAttendanceMode) || (isVirtual ? 'OnlineEventAttendanceMode' : 'OfflineEventAttendanceMode'),
      streamUrl: isVirtual ? url(loc.url) : '',
      venueName: isVirtual ? '' : str(loc.name),
      street: addr.street || '', city: addr.city || '', region: addr.region || '', zip: addr.zip || '', country: addr.country || '',
      performerType: [].concat(perf['@type'] || []).map(normalizeType)[0] === 'Person' ? 'Person' : (perf.name ? 'PerformingGroup' : 'Person'),
      performerName: str(perf.name),
      organizerName: str(deref(e.organizer)) || siteName,
      organizerUrl: url(deref(e.organizer)) || page.origin + '/',
      offerUrl: url(offer.url) || '', price: str(offer.price), currency: str(offer.priceCurrency),
      availability: enumVal(offer.availability), validFrom: str(offer.validFrom),
    };
  }

  // ---------- Job posting ----------
  {
    const j = find('JobPosting') || {};
    const org = deref(j.hiringOrganization) || {};
    const loc = deref([].concat(j.jobLocation || [])[0]) || {};
    const addr = addressParts(deref(loc.address));
    const sal = deref(j.baseSalary) || {};
    const sv = deref(sal.value) || {};
    values.job = {
      title: str(j.title) || title,
      identifier: str(deref(j.identifier)?.value ?? j.identifier),
      description: str(j.description) || description,
      datePosted: toIso(str(j.datePosted)) || PUB,
      validThrough: str(j.validThrough),
      company: str(org.name) || siteName,
      companyUrl: url(org.sameAs) || url(org.url) || page.origin + '/',
      companyLogo: url(org.logo) || site.logo || '',
      industry: str(j.industry),
      employmentType: list(j.employmentType).join(', '),
      remote: /TELECOMMUTE/i.test(str(j.jobLocationType)) ? 'yes' : '',
      street: addr.street || '', city: addr.city || '', region: addr.region || '', zip: addr.zip || '', country: addr.country || '',
      salaryMin: str(sv.minValue ?? sv.value), salaryMax: str(sv.maxValue),
      currency: str(sal.currency), unit: str(sv.unitText).toUpperCase(),
      responsibilities: str(j.responsibilities), skills: str(j.skills), qualifications: str(j.qualifications),
    };
  }

  const existingTypes = uniq(nodes.map((n) => [].concat(n['@type']).map(normalizeType)).flat());
  // Top-level items currently on the page (for the compare view).
  const existing = [];
  const pushTop = (n, format, ctx) => {
    if (Array.isArray(n)) return n.forEach((x) => pushTop(x, format, ctx));
    if (!n || typeof n !== 'object') return;
    const c = n['@context'] ?? ctx;
    if (Array.isArray(n['@graph'])) return n['@graph'].forEach((x) => pushTop(x, format, c));
    if (n['@type']) existing.push({ format, type: [].concat(n['@type']).map(normalizeType).join(', '), node: { '@context': c || 'https://schema.org', ...n } });
  };
  for (const b of blocks) if (b.data) pushTop(b.data, b.format);
  return {
    url: res.url,
    pageUrl,
    title: page.title,
    pageType: cls.type,
    pageTypeLabel: cls.label,
    confidence: cls.confidence,
    reasons: cls.reasons,
    suggested: GEN_FOR_PAGE[cls.type] || 'breadcrumb',
    existingTypes,
    existing: existing.slice(0, 30),
    dates,
    validation,
    values,
  };
}

/** Validate raw HTML. */
export function validateHtml(html, url, httpStatus = 200) {
  const blocks = extractBlocks(html || '');
  const notice = !blocks.length && /__NEXT_DATA__|data-reactroot|ng-version|id=["']app["']/i.test(html || '') ? 'No markup in the raw HTML. This site may inject JSON-LD with JavaScript.' : null;
  return { url, httpStatus, notice, ...validateBlocks(blocks), sources: blocks.map((b) => ({ format: b.format, line: b.line, raw: b.raw ? truncate(b.raw, 20000) : null })) };
}
