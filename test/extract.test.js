import test from 'node:test';
import assert from 'node:assert/strict';
import { ready } from './helpers.js';
import { analyzeHtml } from '../lib/analyze.js';
import { toIso, findDates } from '../lib/dates.js';
import { parseRobots } from '../lib/robots.js';
import { embeddedProducts, embeddedArticle } from '../lib/embedded.js';
import { extractPage } from '../lib/extract.js';

await ready;

test('toIso handles common formats', () => {
  assert.equal(toIso('2024-05-01T09:30:00+0530'), '2024-05-01T09:30:00+05:30');
  assert.equal(toIso('March 12, 2024'), '2024-03-12');
  assert.equal(toIso('12th March 2024'), '2024-03-12');
  assert.equal(toIso('Sept 3, 2023'), '2023-09-03');
  assert.equal(toIso('not a date'), '');
});

test('dates from meta, text and URL', () => {
  const html = '<html><head><meta property="article:published_time" content="2024-02-01T10:00:00Z"></head><body><p>Last updated: March 3, 2024</p></body></html>';
  const page = extractPage(html, 'https://b.test/2024/02/01/post/');
  const d = findDates(html, page, [], 'https://b.test/2024/02/01/post/');
  assert.equal(d.published.value, '2024-02-01T10:00:00+00:00');
  assert.equal(d.modified.value, '2024-03-03');
  const u = findDates('<html></html>', extractPage('<html></html>', 'https://b.test/2023/07/09/x/'), [], 'https://b.test/2023/07/09/x/');
  assert.equal(u.published.source, 'URL path');
});

test('robots.txt rules', () => {
  const r = parseRobots('User-agent: *\nDisallow: /cart\nDisallow: /*?add=\nAllow: /cart/public$\nCrawl-delay: 2');
  assert.equal(r.allowed('https://x.test/'), true);
  assert.equal(r.allowed('https://x.test/cart/1'), false);
  assert.equal(r.allowed('https://x.test/p?add=1'), false);
  assert.equal(r.allowed('https://x.test/cart/public'), true);
  assert.equal(r.crawlDelay, 2);
});

const nextPage = (data) => `<html><head><title>Good Range | Acme</title></head><body><h2>Good Range</h2>
<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: data } })}</script></body></html>`;

test('embedded Next.js product variants', () => {
  const html = nextPage({ products: JSON.stringify({ data: [{ attributes: { Name: 'Good Range', Slug: 'good-range', product_options: { data: [
    { attributes: { Name: 'Variant A', Brand: 'Good', Images: { data: [{ attributes: { url: 'https://cdn.test/a.webp' } }] } } },
    { attributes: { Name: 'Variant B', Brand: 'Good', Images: { data: [{ attributes: { url: 'https://cdn.test/b.webp' } }] } } },
  ] } } }] }) });
  const r = embeddedProducts(html, 'https://acme.test/product/good-range', 'Good Range');
  assert.equal(r.main.name, 'Good Range');
  assert.deepEqual(r.variants.map((v) => v.name), ['Variant A', 'Variant B']);
  const a = analyzeHtml(html, 'https://acme.test/product/good-range');
  assert.equal(a.values.product.productType, 'ProductGroup');
  assert.equal(a.values.product.brand, 'Good');
  assert.equal(a.values.product.variants.length, 2);
});

test('embedded blog: images from content, summary, dates; skips related posts', () => {
  const html = nextPage({ blog: JSON.stringify({ data: [{ attributes: { title: 'My Post', slug: 'my-post', banner_description: 'The real summary of the post.',
    date: '2026-09-11T14:19:00.000Z', updatedAt: '2026-10-21T12:09:00.764Z',
    banner_image: { data: [{ attributes: { url: 'https://cdn.test/banner.webp', formats: { small: { url: 'https://cdn.test/small_banner.webp' } } } }] },
    content_sections: [{ description: '<p>x</p><img src="https://cdn.test/inline1.webp"><img src="https://cdn.test/inline2.jpg">' }],
    related_blogs: { data: [{ attributes: { title: 'Other', banner_image: { data: [{ attributes: { url: 'https://cdn.test/other.webp' } }] } } }] } } }] }) });
  const e = embeddedArticle(html, 'https://acme.test/blogs/my-post', 'My Post');
  assert.deepEqual(e.images, ['https://cdn.test/banner.webp', 'https://cdn.test/inline1.webp', 'https://cdn.test/inline2.jpg']);
  assert.equal(e.description, 'The real summary of the post.');
  const a = analyzeHtml(html, 'https://acme.test/blogs/my-post');
  assert.equal(a.values.article.datePublished, '2026-09-11T14:19:00+00:00');
  assert.equal(a.values.article.dateModified, '2026-10-21T12:09:00+00:00');
});

test('author: byline found, else publisher fallback', () => {
  const withByline = analyzeHtml('<html><head><title>Post</title></head><body><article><h1>Post</h1><span class="author-name">By Jane Doe</span><p>text</p></article></body></html>', 'https://b.test/blog/post');
  assert.equal(withByline.values.article.authorName, 'Jane Doe');
  assert.equal(withByline.values.article.authorType, 'Person');
  const none = analyzeHtml('<html><head><title>Post</title><meta property="og:site_name" content="Acme"></head><body><h1>Post</h1></body></html>', 'https://b.test/blog/post');
  assert.equal(none.values.article.authorType, 'Organization');
});

test('images: icons and data: placeholders are skipped; proxy URLs unwrapped', () => {
  const html = '<html><head><title>T</title></head><body><main><img alt="Search" src="/svg/search.svg"><img src="data:image/gif;base64,R0lG" srcset="/_next/image?url=https%3A%2F%2Fcdn.test%2Fhero.jpg&w=1080 1x"></main></body></html>';
  const p = extractPage(html, 'https://s.test/page');
  assert.equal(p.contentImage, 'https://cdn.test/hero.jpg');
});

test('visible "Published Date: … | Published by Team …" byline', () => {
  const html = `<html><head><title>What is IPO | Mirae Asset Sharekhan</title><meta property="og:type" content="ARTICLE"></head><body>
    <h1>What is IPO</h1><p class="meta">Published Date: Apr 30, 2025 |Published by Team Mirae Asset Sharekhan</p>
    <p>${'An IPO is when a company first sells shares to the public. '.repeat(30)}</p></body></html>`;
  const a = analyzeHtml(html, 'https://www.sharekhan.com/financial-blog/blogs/what-is-ipo');
  assert.equal(a.suggested, 'article');
  assert.equal(a.values.article.datePublished, '2025-04-30');
  assert.equal(a.values.article.authorName, 'Team Mirae Asset Sharekhan');
  assert.equal(a.values.article.authorType, 'Organization');
});
