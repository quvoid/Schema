import test from 'node:test';
import assert from 'node:assert/strict';
import { sectionPath, inSection } from '../lib/sitemap.js';
import { isoDate, generateSchema } from '../lib/generate.js';
import { findDates } from '../lib/dates.js';
import { classify } from '../lib/classify.js';
import { extractPage } from '../lib/extract.js';
import { articleFacts } from '../lib/analyze.js';

test('a path after the domain is kept as the section', () => {
  assert.equal(sectionPath('shriramlife.com/blog'), '/blog');
  assert.equal(sectionPath('https://www.shriramlife.com/blog/?x=1'), '/blog');
  assert.equal(sectionPath('example.com'), '');
  assert.equal(sectionPath('https://example.com/index.html'), '');
});

test('section matching stops at folder boundaries', () => {
  const yes = (u) => assert.ok(inSection(u, '/blog'), u); const no = (u) => assert.ok(!inSection(u, '/blog'), u);
  yes('https://x.com/blog'); yes('https://x.com/blog/'); yes('https://x.com/Blog/a/b');
  no('https://x.com/blogger'); no('https://x.com/'); no('https://x.com/hi/blog/a');
  assert.ok(inSection('https://x.com/anything', ''));
});

test('dates keep their own day', () => {
  assert.equal(isoDate('2026-05-25T00:00:00+05:30'), '2026-05-25T00:00:00+05:30');
  assert.equal(isoDate('2026-05-25'), '2026-05-25');
  assert.equal(isoDate('nonsense'), null);
});

const post = (ld, body = '') => `<html><head><title>What is IRDAI</title>${ld.map((o) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...o })}</script>`).join('')}</head><body><h1>What is IRDAI</h1><li>Updated On:16 Dec 2026</li>${body}</body></html>`;

test('conflicting article dates: earliest is used whatever the order, and flagged', () => {
  const good = { '@type': 'BlogPosting', datePublished: '2026-05-25T00:00:00+05:30' };
  const bad = { '@type': 'Article', datePublished: '16 Dec 2026' };
  for (const ld of [[good, bad], [bad, good]]) {
    const d = findDates(post(ld), { metas: {} }, ld, 'https://x.com/blog/a');
    assert.equal(d.published.value, '2026-05-25T00:00:00+05:30');
    assert.deepEqual(d.conflict, ['2026-05-25', '2026-12-16']);
  }
});

test('bulk code uses the dates and author found on the page', () => {
  const url = 'https://x.com/blog/life/what-is-irdai';
  const html = post([{ '@type': 'BlogPosting', datePublished: '2026-05-25T00:00:00+05:30' }], '<p>Written by Asha Rao</p>');
  const page = extractPage(html, url);
  const f = articleFacts(html, url, page, 'X');
  Object.assign(page, { published: f.published.value, modified: f.modified.value, byline: f.byline });
  const g = generateSchema({ url, pageType: 'blog_post', required: ['BlogPosting'], recommended: [] }, page, { name: 'X', sameAs: [] });
  const node = g.graph['@graph'].find((n) => n['@type'] === 'BlogPosting');
  assert.equal(node.datePublished, '2026-05-25T00:00:00+05:30');
  assert.equal(node.dateModified, '2026-12-16');
  assert.deepEqual(node.author, { '@type': 'Person', name: 'Asha Rao' });
  assert.ok(!g.todos.some((t) => /datePublished|author/.test(t)));
});

test('a blog folder with posts under it is a listing, a lone page is a post', () => {
  const u = 'https://x.com/blog/life-insurance'; const page = extractPage(post([]), u);
  assert.equal(classify(page, u, { childCount: 12 }).type, 'listing');
  assert.equal(classify(page, u).type, 'blog_post');
});
