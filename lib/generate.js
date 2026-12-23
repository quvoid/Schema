import { truncate, titleCase, uniq } from './html.js';
import { toIso } from './dates.js';

// Builds a connected JSON-LD @graph for a scanned page. Every node links by @id
// to the site's Organization and WebSite so the graph is consistent sitewide.
// Values the page doesn't expose are emitted as "TODO: …" placeholders and listed
// in `todos` so nothing invented ships silently.

const PAGE_NODE = {
  about: 'AboutPage', contact: 'ContactPage', listing: 'CollectionPage', product_category: 'CollectionPage',
  faq: 'FAQPage', profile: 'ProfilePage', product: 'ItemPage',
};

export function cleanTitle(title, siteName) {
  if (!title) return '';
  const parts = title.split(/\s+[|\-–—:·•]\s+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    const filtered = parts.filter((p) => p.toLowerCase() !== (siteName || '').toLowerCase());
    return filtered[0] || parts[0];
  }
  return title.trim();
}

/** ISO 8601, keeping the original day and timezone (never converted to UTC, which can shift the day). */
export function isoDate(v) {
  return toIso(v) || null;
}

function availability(v) {
  if (!v) return null;
  const s = String(v).toLowerCase().replace(/[^a-z]/g, '');
  const map = { instock: 'InStock', outofstock: 'OutOfStock', preorder: 'PreOrder', backorder: 'BackOrder', discontinued: 'Discontinued', limitedavailability: 'LimitedAvailability', oos: 'OutOfStock' };
  const key = Object.keys(map).find((k) => s.includes(k));
  return key ? `https://schema.org/${map[key]}` : null;
}

export function breadcrumbs(url, pageName, siteName) {
  const u = new URL(url);
  const segs = u.pathname.split('/').filter(Boolean);
  const trailing = u.pathname.endsWith('/');
  const items = [{ name: siteName || 'Home', item: u.origin + '/' }];
  segs.forEach((seg, i) => {
    const isLast = i === segs.length - 1;
    const href = u.origin + '/' + segs.slice(0, i + 1).join('/') + (isLast ? (trailing ? '/' : '') : '/');
    let name = isLast ? pageName : titleCase(decodeURIComponent(seg).replace(/\.(html?|php|aspx?)$/, ''));
    if (/^[a-z]{2}([-_][a-z]{2})?$/i.test(seg) && i === 0) return; // skip locale prefix
    if (/^\d+$/.test(seg) && !isLast) return; // skip /2024/05/ date parts
    items.push({ name: name || titleCase(seg), item: isLast ? url : href });
  });
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.item })),
  };
}

/** User-entered author/organization, whatever the caller sent. */
export function readDetails(d) {
  const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 500) : '');
  const link = (v) => (/^https?:\/\/\S+$/i.test(text(v)) ? text(v) : '');
  const a = d?.author; const o = d?.org;
  return {
    author: text(a?.name) ? { type: a.type === 'Organization' ? 'Organization' : 'Person', name: text(a.name), url: link(a.url) } : null,
    org: o ? { name: text(o.name), url: link(o.url), logo: link(o.logo) } : null,
    keepAuthors: !!d?.keepAuthors,
  };
}

export function generateSchema(result, page, site, { pageType, details } = {}) {
  const given = readDetails(details);
  const url = page.canonical && new URL(page.canonical).origin === page.origin ? page.canonical : (result.finalUrl || result.url);
  const origin = new URL(url).origin;
  const type = pageType || result.pageType;
  const todos = [];
  const T = (field, hint) => { todos.push(`${field}: ${hint}`); return `TODO: ${hint}`; };

  const ids = {
    org: `${origin}/#organization`,
    website: `${origin}/#website`,
    webpage: `${url}#webpage`,
    breadcrumb: `${url}#breadcrumb`,
    image: `${url}#primaryimage`,
    main: `${url}#main`,
  };
  const siteName = site?.name || new URL(origin).hostname;
  const titleName = cleanTitle(page.title, siteName);
  const h1 = page.h1 && page.h1.length <= 90 ? page.h1 : '';
  const name = truncate(h1 || titleName || page.h1 || siteName, 150);
  const description = truncate(page.description || page.firstParagraph || '', 300) || undefined;
  const image = page.ogImage || page.contentImage || undefined;
  const lang = page.lang || site?.lang || undefined;
  const needs = new Set([...(result.required || []), ...(result.recommended || [])]);
  const graph = [];

  // --- Organization (full on home/about/contact, compact elsewhere) ---
  const fullOrg = ['home', 'about', 'contact'].includes(type);
  const org = { '@type': 'Organization', '@id': ids.org, name: given.org?.name || siteName, url: given.org?.url || origin + '/' };
  if (given.org?.logo) org.logo = { '@type': 'ImageObject', url: given.org.logo };
  else if (site?.logo) org.logo = { '@type': 'ImageObject', url: site.logo };
  else if (fullOrg) org.logo = { '@type': 'ImageObject', url: T('logo', 'absolute URL of your logo (min 112x112px)') };
  if (site?.sameAs?.length) org.sameAs = site.sameAs;
  else if (fullOrg) org.sameAs = [T('sameAs', 'social profile URLs (LinkedIn, X, Facebook, Instagram…)')];
  if (fullOrg) {
    if (site?.description) org.description = truncate(site.description, 300);
    const phone = page.phones[0] || site?.telephone;
    const email = page.emails[0] || site?.email;
    if (phone || email || type === 'contact') {
      org.contactPoint = {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        ...(phone ? { telephone: phone } : { telephone: T('telephone', 'customer service phone in international format') }),
        ...(email ? { email } : {}),
      };
    }
    const addr = page.address || site?.address;
    if (addr && type !== 'home') org.address = { '@type': 'PostalAddress', streetAddress: addr };
  }
  graph.push(org);

  // --- WebSite ---
  const website = { '@type': 'WebSite', '@id': ids.website, url: origin + '/', name: siteName, publisher: { '@id': ids.org } };
  if (lang) website.inLanguage = lang;
  graph.push(website);

  // --- WebPage (typed) ---
  const pageNodeType = PAGE_NODE[type] || 'WebPage';
  const webpage = {
    '@type': pageNodeType,
    '@id': ids.webpage,
    url,
    name: page.title || name,
    isPartOf: { '@id': ids.website },
  };
  if (description) webpage.description = description;
  if (lang) webpage.inLanguage = lang;
  if (type !== 'home') webpage.breadcrumb = { '@id': ids.breadcrumb };
  if (type === 'home' || type === 'about') webpage.about = { '@id': ids.org };
  if (image) {
    webpage.primaryImageOfPage = { '@id': ids.image };
    graph.push({ '@type': 'ImageObject', '@id': ids.image, url: image, contentUrl: image });
  }
  const pub = isoDate(page.published);
  const mod = isoDate(page.modified);
  if (pub) webpage.datePublished = pub;
  if (mod) webpage.dateModified = mod;
  graph.push(webpage);

  // --- Breadcrumbs ---
  if (type !== 'home') graph.push({ '@id': ids.breadcrumb, ...breadcrumbs(url, name, siteName) });

  // --- Main entity per page type ---
  const main = mainEntity();
  if (main) {
    graph.push(main);
    if (['blog_post', 'case_study', 'product', 'service', 'event', 'job', 'location', 'recipe', 'video', 'course', 'profile'].includes(type)) {
      webpage.mainEntity = { '@id': main['@id'] };
    }
  }

  // --- FAQ (page type FAQ, or FAQ section on another page) ---
  if (page.faqs.length && (type === 'faq' || needs.has('FAQPage'))) {
    const qa = page.faqs.slice(0, 30).map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } }));
    if (type === 'faq') webpage.mainEntity = qa;
    else graph.push({ '@type': 'FAQPage', '@id': `${url}#faq`, isPartOf: { '@id': ids.webpage }, mainEntity: qa });
  } else if (type === 'faq') {
    webpage.mainEntity = [{ '@type': 'Question', name: T('question', 'question text exactly as shown on page'), acceptedAnswer: { '@type': 'Answer', text: T('answer', 'answer text exactly as shown on page') } }];
  }

  // --- Video found on a non-video page ---
  if (type !== 'video' && page.videos.length && needs.has('VideoObject')) graph.push(videoNode(page.videos[0], `${url}#video`));

  // --- ItemList on listing pages ---
  if (['listing', 'product_category'].includes(type)) {
    if (page.childLinks.length) {
      const list = {
        '@type': 'ItemList', '@id': `${url}#itemlist`,
        itemListElement: page.childLinks.slice(0, 30).map((u, i) => ({ '@type': 'ListItem', position: i + 1, url: u })),
      };
      graph.push(list);
      webpage.mainEntity = { '@id': list['@id'] };
    } else {
      todos.push('ItemList: no child item links detected; add the listed item URLs manually');
    }
  }

  return {
    url,
    pageType: type,
    graph: { '@context': 'https://schema.org', '@graph': graph },
    types: uniq(graph.map((n) => n['@type'])).flat(),
    todos,
  };

  // ---------------- helpers ----------------
  function author() {
    if (given.author && !(given.keepAuthors && page.byline)) {
      const { type: t, name: n, url: u } = given.author;
      if (t === 'Organization' && n.toLowerCase() === org.name.toLowerCase()) return { '@id': ids.org };
      return { '@type': t, name: n, ...(u ? { url: u } : {}) };
    }
    if (page.byline) return { '@type': page.byline.type, name: page.byline.name, ...(page.byline.url ? { url: page.byline.url } : {}) };
    if (page.author && !/^https?:/.test(page.author) && !/^@/.test(page.author)) return { '@type': 'Person', name: page.author };
    if (page.author && /^https?:/.test(page.author)) return { '@type': 'Person', name: T('author.name', 'author full name'), url: page.author };
    return { '@type': 'Person', name: T('author.name', 'author full name'), url: T('author.url', 'URL of the author profile page') };
  }

  function videoNode(v, id) {
    const node = { '@type': 'VideoObject', '@id': id, name, description: description || T('description', 'video description') };
    if (v.provider === 'youtube') {
      node.thumbnailUrl = `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
      node.embedUrl = `https://www.youtube.com/embed/${v.id}`;
      node.contentUrl = `https://www.youtube.com/watch?v=${v.id}`;
    } else if (v.provider === 'vimeo') {
      node.embedUrl = `https://player.vimeo.com/video/${v.id}`;
      node.thumbnailUrl = image || T('thumbnailUrl', 'video thumbnail image URL');
    } else {
      node.contentUrl = v.src;
      node.thumbnailUrl = image || T('thumbnailUrl', 'video thumbnail image URL');
    }
    node.uploadDate = pub || T('uploadDate', 'ISO 8601 upload date, e.g. 2024-05-01');
    return node;
  }

  function mainEntity() {
    const id = ids.main;
    switch (type) {
      case 'blog_post':
      case 'case_study': {
        const node = {
          '@type': type === 'case_study' ? 'Article' : 'BlogPosting',
          '@id': id,
          headline: truncate(name, 110),
          ...(description ? { description } : {}),
          image: image ? [image] : [T('image', 'featured image URL (≥1200px wide)')],
          datePublished: pub || T('datePublished', 'ISO 8601 publish date'),
          ...(mod ? { dateModified: mod } : {}),
          author: author(),
          publisher: { '@id': ids.org },
          mainEntityOfPage: { '@id': ids.webpage },
          isPartOf: { '@id': ids.webpage },
        };
        if (page.wordCount > 100) node.wordCount = page.wordCount;
        if (lang) node.inLanguage = lang;
        return node;
      }
      case 'product': {
        const ip = page.itemprops;
        const m = page.metas;
        const price = m['product:price:amount'] || m['og:price:amount'] || ip.price;
        const currency = m['product:price:currency'] || m['og:price:currency'] || ip.priceCurrency;
        const avail = availability(m['product:availability'] || m['og:availability'] || ip.availability);
        const brand = m['product:brand'] || m['og:brand'] || ip.brand;
        const node = {
          '@type': 'Product', '@id': id, name,
          ...(description ? { description } : {}),
          image: image ? [image] : [T('image', 'product image URL')],
          ...(ip.sku ? { sku: ip.sku } : { sku: T('sku', 'product SKU') }),
          brand: { '@type': 'Brand', name: brand || siteName },
          offers: {
            '@type': 'Offer',
            url,
            price: price ? String(price).replace(/[^\d.]/g, '') : T('offers.price', 'numeric price, e.g. 49.99'),
            priceCurrency: currency || T('offers.priceCurrency', 'ISO 4217 currency, e.g. USD / INR'),
            availability: avail || 'https://schema.org/InStock',
            itemCondition: 'https://schema.org/NewCondition',
            seller: { '@id': ids.org },
          },
        };
        for (const g of ['gtin', 'gtin8', 'gtin12', 'gtin13', 'gtin14', 'mpn']) if (ip[g]) node[g] = ip[g];
        if (!avail) todos.push('offers.availability: defaulted to InStock, verify');
        if (page.rating) {
          node.aggregateRating = { '@type': 'AggregateRating', ratingValue: page.rating, reviewCount: T('reviewCount', 'number of reviews shown on page') };
        }
        return node;
      }
      case 'service':
        return {
          '@type': 'Service', '@id': id, name,
          ...(description ? { description } : {}),
          serviceType: name,
          provider: { '@id': ids.org },
          areaServed: T('areaServed', 'country/region/city you serve, e.g. "India" or "Worldwide"'),
          url,
          ...(image ? { image } : {}),
        };
      case 'profile':
        return {
          '@type': 'Person', '@id': id, name,
          url,
          ...(image ? { image } : {}),
          ...(description ? { description } : {}),
          jobTitle: T('jobTitle', "person's role / job title"),
          worksFor: { '@id': ids.org },
          sameAs: [T('sameAs', "person's LinkedIn / social profile URLs")],
        };
      case 'event': {
        const start = page.times[0] || page.itemprops.startDate;
        return {
          '@type': 'Event', '@id': id, name,
          ...(description ? { description } : {}),
          ...(image ? { image: [image] } : {}),
          startDate: isoDate(start) || T('startDate', 'ISO 8601 start date-time with timezone, e.g. 2025-03-01T18:00+05:30'),
          endDate: isoDate(page.times[1]) || T('endDate', 'ISO 8601 end date-time'),
          eventStatus: 'https://schema.org/EventScheduled',
          eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
          location: { '@type': 'Place', name: T('location.name', 'venue name'), address: { '@type': 'PostalAddress', streetAddress: page.address || T('location.address', 'venue street address') } },
          organizer: { '@id': ids.org },
          offers: { '@type': 'Offer', url, price: T('offers.price', 'ticket price (0 if free)'), priceCurrency: T('offers.priceCurrency', 'currency code'), availability: 'https://schema.org/InStock' },
        };
      }
      case 'job':
        return {
          '@type': 'JobPosting', '@id': id,
          title: name,
          description: page.firstParagraph ? `<p>${truncate(page.firstParagraph, 2000)}</p>` : T('description', 'full job description (HTML allowed)'),
          datePosted: (pub || '').slice(0, 10) || T('datePosted', 'ISO 8601 date the job was posted'),
          validThrough: T('validThrough', 'ISO 8601 expiry date'),
          employmentType: T('employmentType', 'FULL_TIME | PART_TIME | CONTRACTOR | INTERN …'),
          hiringOrganization: { '@id': ids.org },
          jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressLocality: T('jobLocation.addressLocality', 'city'), addressCountry: T('jobLocation.addressCountry', 'ISO country code, e.g. IN') } },
          directApply: true,
        };
      case 'location':
        return {
          '@type': 'LocalBusiness', '@id': id,
          name: name.toLowerCase().includes(siteName.toLowerCase()) ? name : `${siteName} – ${name}`,
          url,
          ...(image ? { image } : { image: T('image', 'photo of the location') }),
          telephone: page.phones[0] || T('telephone', 'location phone number'),
          address: page.address
            ? { '@type': 'PostalAddress', streetAddress: page.address }
            : { '@type': 'PostalAddress', streetAddress: T('address.streetAddress', 'street'), addressLocality: T('address.addressLocality', 'city'), postalCode: T('address.postalCode', 'postal code'), addressCountry: T('address.addressCountry', 'country code') },
          geo: { '@type': 'GeoCoordinates', latitude: T('geo.latitude', 'latitude'), longitude: T('geo.longitude', 'longitude') },
          openingHoursSpecification: [{ '@type': 'OpeningHoursSpecification', dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], opens: T('opens', 'opening time HH:MM'), closes: T('closes', 'closing time HH:MM') }],
          parentOrganization: { '@id': ids.org },
        };
      case 'recipe':
        return {
          '@type': 'Recipe', '@id': id, name,
          image: image ? [image] : [T('image', 'recipe photo URL')],
          ...(description ? { description } : {}),
          author: author(),
          datePublished: pub || T('datePublished', 'ISO 8601 publish date'),
          recipeIngredient: [T('recipeIngredient', 'one string per ingredient')],
          recipeInstructions: [{ '@type': 'HowToStep', text: T('recipeInstructions', 'one HowToStep per step') }],
          totalTime: T('totalTime', 'ISO 8601 duration, e.g. PT45M'),
          recipeYield: T('recipeYield', 'servings, e.g. "4 servings"'),
        };
      case 'video':
        return page.videos.length ? videoNode(page.videos[0], id) : {
          '@type': 'VideoObject', '@id': id, name, description: description || T('description', 'video description'),
          thumbnailUrl: image || T('thumbnailUrl', 'thumbnail URL'), uploadDate: pub || T('uploadDate', 'ISO 8601 upload date'),
          contentUrl: T('contentUrl', 'video file or watch URL'),
        };
      case 'course':
        return {
          '@type': 'Course', '@id': id, name,
          description: description || T('description', 'course description'),
          provider: { '@id': ids.org },
          ...(image ? { image } : {}),
          offers: { '@type': 'Offer', category: T('offers.category', 'Paid | Free | Subscription'), price: T('offers.price', 'price'), priceCurrency: T('offers.priceCurrency', 'currency code') },
          hasCourseInstance: { '@type': 'CourseInstance', courseMode: T('courseMode', 'Online | Onsite | Blended'), courseWorkload: T('courseWorkload', 'ISO 8601 duration, e.g. PT20H') },
        };
      case 'pricing':
        if (!needs.has('Product')) return null;
        return {
          '@type': 'Product', '@id': id, name: `${siteName} plans`,
          ...(description ? { description } : {}),
          brand: { '@type': 'Brand', name: siteName },
          offers: [{ '@type': 'Offer', name: T('offers.name', 'plan name'), price: T('offers.price', 'plan price'), priceCurrency: T('offers.priceCurrency', 'currency code'), url }],
        };
      default:
        return null;
    }
  }
}

export function scriptTag(graph) {
  return `<script type="application/ld+json">\n${JSON.stringify(graph, null, 2)}\n</script>`;
}

