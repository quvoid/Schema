import test from 'node:test';
import assert from 'node:assert/strict';
import { contentMismatches, duplicateTypes, seenOnPage } from '../lib/review.js';
import { zip, xlsxText, buildXlsx } from '../ui/src/lib/xlsx.js';

const filler = ' lorem ipsum dolor sit amet'.repeat(20);
const page = { title: 'Blue Running Shoe | Shop', h1: 'Blue Running Shoe', description: '', text: `Blue Running Shoe now ₹1,499 rated 4.5 out of 5.${filler}` };

test('schema values that are on the page pass', () => {
  const ents = [{ '@type': 'Product', name: 'Blue Running Shoe', offers: { '@type': 'Offer', price: '1499' }, aggregateRating: { '@type': 'AggregateRating', ratingValue: 4.5 } }];
  assert.deepEqual(contentMismatches(ents, page), []);
});

test('values not on the page are flagged; TODOs and videos are skipped', () => {
  const ents = [
    { '@type': 'Product', name: 'Red Hiking Boot', offers: { '@type': 'Offer', price: '2999' } },
    { '@type': 'VideoObject', name: 'Some YouTube title' },
    { '@type': 'Article', headline: 'TODO: headline' },
  ];
  const mm = contentMismatches(ents, page);
  assert.deepEqual(mm.map((m) => `${m.type}.${m.prop}`), ['Product.name', 'Offer.price']);
});

test('too little text: no judgement', () => {
  assert.deepEqual(contentMismatches([{ '@type': 'Product', name: 'X Y Z' }], { title: '', h1: '', text: 'short' }), []);
});

test('duplicate singleton types', () => {
  assert.deepEqual(duplicateTypes([{ '@type': 'Organization', name: 'A' }, { '@type': 'Organization', name: 'B' }, { '@type': 'Person' }, { '@type': 'Person' }]), [{ type: 'Organization', count: 2 }]);
  assert.deepEqual(duplicateTypes([{ '@type': 'Organization', '@id': '#o' }, { '@type': 'Organization', '@id': '#o' }]), []);
});

test('fuzzy word match', () => {
  assert.ok(seenOnPage('The Blue Running Shoe', 'blue running shoe for men'));
});

test('xlsx reader finds URLs in a workbook', async () => {
  const bytes = buildXlsx([{ name: 'S', columns: [{ header: 'URL' }], rows: [['https://a.com/x'], ['https://b.com/y?z=1&q=2']] }]);
  const text = await xlsxText(bytes);
  assert.match(text, /https:\/\/a\.com\/x/);
  assert.match(text, /https:\/\/b\.com\/y\?z=1&q=2/);
  assert.ok(zip([{ name: 'a.txt', data: 'hi' }]).length > 0);
});

test('blog posts under compound section names are detected', async () => {
  const { classify } = await import('../lib/classify.js');
  const { extractPage } = await import('../lib/extract.js');
  const html = '<html><head><title>What is IPO</title><meta property="og:type" content="ARTICLE"></head><body><h1>What is IPO</h1><p>' + 'text '.repeat(300) + '</p></body></html>';
  const t = (u) => classify(extractPage(html, u), u).type;
  assert.equal(t('https://www.sharekhan.com/financial-blog/blogs/what-is-ipo'), 'blog_post');
  assert.equal(t('https://example.com/company-news/2024-results'), 'blog_post');
  assert.equal(t('https://example.com/blog/my-post'), 'blog_post');
  assert.equal(t('https://example.com/financial-blog/blogs'), 'listing');
  assert.equal(t('https://example.com/blog'), 'listing');
  assert.equal(t('https://example.com/news/company-news-today'), 'blog_post');
});

test('a promo video upload date is not used as the article publish date', async () => {
  const { findDates } = await import('../lib/dates.js');
  const page = { metas: {}, itemprops: {} };
  const d = findDates('<html></html>', page, [{ '@type': 'VideoObject', uploadDate: '2025-05-08T10:00:00+05:30' }], 'https://x.com/blog/a');
  assert.equal(d.published?.value ?? null, null);
  const d2 = findDates('<html></html>', page, [{ '@type': 'VideoObject', uploadDate: '2025-05-08' }, { '@type': 'BlogPosting', datePublished: '2024-01-02' }], 'https://x.com/blog/a');
  assert.equal(d2.published.value, '2024-01-02');
});
