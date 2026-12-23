import { FAMILY, PAGE_TYPES } from './schemaTypes.js';

// Scores every candidate page type from four signal groups (URL structure,
// CMS body classes, Open Graph, existing schema, on-page content) and picks
// the strongest. Returns reasons so users can see *why* a type was chosen.

const LOCALE = /^[a-z]{2}([-_][a-z]{2})?$/i;
const BLOG = /^(blog|blogs|news|articles?|posts?|insights?|stories|journal|magazine|updates|press|press-releases|newsroom|resources|learn|guides?|knowledge-base|kb|tutorials?)$/;
// Compound section names: financial-blog, company-news, insights-hub …
const BLOGISH = /(^|-)(blog|blogs|news|articles|insights)(-|$)/;
const TAXONOMY = /^(category|categories|tag|tags|topics?|archive|archives|author|page|series)$/;

const has = (types, fam) => types.some((t) => (FAMILY[fam] || [fam]).includes(t));

export function classify(page, url, { childCount = 0 } = {}) {
  const u = new URL(url);
  let path = decodeURIComponent(u.pathname).toLowerCase().replace(/\/index\.(html?|php|aspx?)$/, '/').replace(/\.(html?|php|aspx?)$/, '');
  let segs = path.split('/').filter(Boolean);
  if (segs.length && LOCALE.test(segs[0]) && !BLOG.test(segs[0])) segs = segs.slice(1);
  path = '/' + segs.join('/');
  const depth = segs.length;
  const first = segs[0] || '';
  const last = segs[depth - 1] || '';

  const score = {};
  const reasons = {};
  const add = (type, pts, why) => {
    score[type] = (score[type] || 0) + pts;
    (reasons[type] ||= []).push(why);
  };
  const lastIs = (re) => re.test(last);
  const firstIs = (re) => re.test(first);

  // ---- URL structure ----
  if (depth === 0 && !u.search) add('home', 100, 'Root URL of the site');

  // Blog sections, including compound names like /financial-blog/blogs/… or /company-news/.
  let blogIdx = -1;
  if (segs[0] && (BLOG.test(segs[0]) || BLOGISH.test(segs[0]))) blogIdx = 0;
  // A nested blog folder (/financial-blog/blogs/…): exact names like "blogs", or compound ones with a slug after.
  if (blogIdx === 0 && depth >= 2 && (BLOG.test(segs[1]) || BLOGISH.test(segs[1])) && (depth > 2 || BLOG.test(segs[1]))) blogIdx = 1;
  if (blogIdx >= 0) {
    const sec = segs.slice(0, blogIdx + 1).join('/');
    if (blogIdx === depth - 1) add('listing', 45, `/${sec}/ index URL`);
    else if (childCount >= 2) add('listing', 60, `Has ${childCount} pages under it`);
    else if (TAXONOMY.test(segs[blogIdx + 1])) add('listing', 45, `/${sec}/${segs[blogIdx + 1]}/ archive URL`);
    else add('blog_post', 45, `URL inside /${sec}/`);
  }
  const kbIdx = segs.findIndex((x) => /^(glossary|dictionary|wiki|docs|documentation|definitions?|encyclopedia)$/.test(x));
  if (kbIdx >= 0 && blogIdx < 0) {
    if (kbIdx < depth - 1) add('blog_post', 40, `Entry inside /${segs[kbIdx]}/`);
    else add('listing', 40, `/${segs[kbIdx]}/ index`);
  }
  if (segs.some((s) => TAXONOMY.test(s)) && blogIdx < 0) {
    if (segs.includes('author') && depth >= 2 && last !== 'author') add('profile', 30, 'Author archive URL');
    add('listing', 40, 'Category/tag/archive URL');
  }
  if (/\/page\/\d+$/.test(path) || /[?&](page|p)=\d+/.test(u.search)) add('listing', 35, 'Paginated URL');
  if (/\/(19|20)\d{2}\/\d{1,2}(\/\d{1,2})?\/[^/]+$/.test(path)) add('blog_post', 50, 'Date-based permalink');

  if (segs.includes('products') && depth >= 2 && last !== 'products') add('product', 45, 'URL contains /products/<item>');
  else if (firstIs(/^(product|shop|store|item|items|p|dp|buy)$/) && depth >= 2) add('product', 35, `URL inside /${first}/`);
  if (firstIs(/^(collections?|categor(y|ies)|c|department|departments|catalog|catalogue|product-category|shop)$/) && !segs.includes('products')) {
    add('product_category', depth === 1 && first !== 'shop' ? 25 : 35, `/${first}/ catalog URL`);
  }

  const SERVICE = /^(services?|solutions?|what-we-do|offerings?|capabilities|expertise|practice-areas?|treatments?|procedures?|industries|use-cases)$/;
  if (firstIs(SERVICE)) {
    if (depth >= 2) add('service', 45, `URL inside /${first}/`);
    else { add('service', 30, `/${first}/ hub`); add('listing', 15, 'Hub page'); }
  }
  if (lastIs(/^(about|about-us|aboutus|company|who-we-are|our-story|mission|history|our-company|why-us)$/)) add('about', 60, `"${last}" URL`);
  if (lastIs(/^(contact|contact-us|contactus|get-in-touch|reach-us|enquiry|inquiry|enquire|book-a-demo|request-a-quote|support)$/)) add('contact', 55, `"${last}" URL`);
  if (lastIs(/^(faqs?|frequently-asked-questions)$/)) add('faq', 60, `"${last}" URL`);
  else if (lastIs(/^(help|questions|help-center)$/)) add('faq', 30, `"${last}" URL`);

  const PEOPLE = /^(team|our-team|people|staff|authors?|doctors?|dentists?|physicians?|attorneys?|lawyers?|leadership|experts?|speakers?|members?|instructors?|advisors?|board|consultants?)$/;
  if (firstIs(PEOPLE) && depth >= 2) add('profile', 50, `URL inside /${first}/`);
  else if (lastIs(PEOPLE)) add('page', 25, 'Team listing page');

  if (firstIs(/^(events?|webinars?|conferences?|workshops?|meetups?|shows|concerts?|tickets?)$/)) {
    if (depth >= 2) add('event', 45, `URL inside /${first}/`); else add('listing', 35, 'Events index');
  }
  if (firstIs(/^(careers?|jobs?|vacancies|openings|positions|join-us|work-with-us|hiring|job)$/)) {
    if (depth >= 2) add('job', 45, `URL inside /${first}/`); else add('listing', 30, 'Careers index');
  }
  if (firstIs(/^(locations?|stores?|branches|branch|offices?|clinics?|dealers?|find-us|store-locator|near-me|areas?|service-areas?|cities)$/)) {
    if (depth >= 2) add('location', 45, `URL inside /${first}/`); else { add('listing', 25, 'Locations index'); add('location', 15, 'Locations index'); }
  }
  if (firstIs(/^recipes?$/) && depth >= 2) add('recipe', 50, 'URL inside /recipes/');
  if (firstIs(/^(videos?|watch|tv)$/) && depth >= 2) add('video', 40, `URL inside /${first}/`);
  if (firstIs(/^(courses?|programs?|programmes?|training|classes|academy|certifications?|bootcamps?)$/) && depth >= 2) add('course', 45, `URL inside /${first}/`);
  if (lastIs(/^(pricing|plans|prices|price-list|rates|packages|plans-and-pricing|plans-pricing)$/)) add('pricing', 60, `"${last}" URL`);
  if (lastIs(/^(privacy|terms|cookies?|legal|disclaimer|refunds?|returns?|shipping|gdpr|ccpa|accessibility|imprint|impressum|sitemap|dmca|eula|tos)([-_].*)?$|-(policy|terms|conditions)$/)) add('legal', 60, `"${last}" URL`);
  if (firstIs(/^(case-studies|case-study|portfolio|work|projects?|success-stories|customer-stories|showcase)$/)) {
    if (depth >= 2) add('case_study', 45, `URL inside /${first}/`); else add('listing', 30, `/${first}/ index`);
  }

  // ---- CMS body classes (WordPress / Shopify / Webflow etc.) ----
  const bodyTokens = (page.bodyClass || '').split(/\s+/).filter(Boolean);
  const bcHas = (re) => bodyTokens.some((tok) => re.test(tok));
  const isSingle = bcHas(/^single(-|$)/);
  if (bcHas(/^(home|front-page|template-index|page-home)$/)) add('home', 30, 'CMS body class: home');
  if (bcHas(/^(single-post|template-article|post-template-default)$/)) add('blog_post', 40, 'CMS body class: single post');
  if (bcHas(/^(single-product|template-product|product-template)$/)) add('product', 50, 'CMS body class: product');
  if (bcHas(/^(tax-product_cat|template-collection|woocommerce-shop|post-type-archive-product|template-list-collections)$/)) add('product_category', 45, 'CMS body class: product category');
  if (bcHas(/^(blog|template-blog|archive|category|tag|search-results)$/) && !isSingle) add('listing', 30, 'CMS body class: archive');
  if (bcHas(/^single-(job|job_listing|jobs)$/)) add('job', 40, 'CMS body class: job');
  if (bcHas(/^single-(event|tribe_events|events)$/)) add('event', 40, 'CMS body class: event');
  if (bcHas(/^single-(service|services)$/)) add('service', 35, 'CMS body class: service');
  if (bcHas(/^(single-(team|people|staff|member)|author)$/)) add('profile', 30, 'CMS body class: profile');
  if (bcHas(/^single-(recipe|wprm_recipe)$/)) add('recipe', 40, 'CMS body class: recipe');

  // ---- Open Graph ----
  const og = page.ogType;
  if (og === 'article') add('blog_post', page.published ? 30 : 12, page.published ? 'og:type=article with publish date' : 'og:type=article');
  if (/product/.test(og) || page.metas['product:price:amount']) add('product', 45, 'og:type / product price meta');
  if (og === 'profile') add('profile', 40, 'og:type=profile');
  if (/^video/.test(og)) add('video', 30, 'og:type=video');
  if (page.published && og !== 'article') add('blog_post', 15, 'Has article:published_time');

  // ---- Existing schema ----
  const t = page.schema.topTypes;
  if (has(t, 'Article')) add('blog_post', 35, 'Already marked up as Article/BlogPosting');
  if (has(t, 'Product')) add('product', 45, 'Already has Product schema');
  if (t.includes('Recipe')) add('recipe', 50, 'Already has Recipe schema');
  if (has(t, 'Event')) add('event', 40, 'Already has Event schema');
  if (t.includes('JobPosting')) add('job', 50, 'Already has JobPosting schema');
  if (t.includes('Course')) add('course', 40, 'Already has Course schema');
  if (t.includes('FAQPage')) add('faq', 20, 'Already has FAQPage schema');
  if (t.includes('AboutPage')) add('about', 40, 'Already marked up as AboutPage');
  if (t.includes('ContactPage')) add('contact', 40, 'Already marked up as ContactPage');
  if (t.includes('ProfilePage')) add('profile', 40, 'Already marked up as ProfilePage');
  if (has(t, 'CollectionPage')) add('listing', 20, 'Already marked up as CollectionPage');
  if (t.includes('Service')) add('service', 25, 'Already has Service schema');
  if (t.includes('VideoObject') && page.wordCount < 500) add('video', 25, 'VideoObject on a short page');
  if (has(t, 'LocalBusiness') && depth > 0) add('location', 15, 'LocalBusiness schema on inner page');

  // ---- Content signals ----
  if (page.priceSignals && page.cartSignals) add('product', 35, 'Price + add-to-cart on page');
  else if (page.cartSignals && depth >= 1) add('product', 10, 'Add-to-cart button');
  if (page.faqs.length >= 4) add('faq', 25, `${page.faqs.length} question/answer pairs found`);
  if (page.videos.length && page.wordCount < 350) add('video', 20, 'Embedded video, little text');
  if (page.published && page.author) add('blog_post', 15, 'Has author + publish date');
  if (page.wordCount > 900 && page.times.length && depth >= 1) add('blog_post', 10, 'Long-form content with dates');
  if (page.hasForm && page.phones.length && depth === 1) add('contact', 8, 'Form + phone number');
  if (page.childLinks.length >= 8 && page.wordCount < 1200 && depth >= 1) add('listing', 12, `Links to ${page.childLinks.length} child pages`);

  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  let [type, best] = ranked[0] || ['page', 0];
  if (best < 25) { type = 'page'; }
  const confidence = best >= 60 ? 'high' : best >= 35 ? 'medium' : 'low';
  return {
    type,
    label: PAGE_TYPES[type].label,
    confidence,
    score: best,
    reasons: (reasons[type] || ['No strong signals; treated as a general page']).slice(0, 5),
    alternatives: ranked.slice(1, 3).filter(([, s]) => s >= 25).map(([k, s]) => ({ type: k, score: s })),
  };
}
