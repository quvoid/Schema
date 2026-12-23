import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveHtml, embeddedJsonLd, needsRender, setRenderer, countJsonLd } from '../lib/jsSchema.js';
import { extractPage } from '../lib/extract.js';

const ld = (t) => JSON.stringify({ '@context': 'https://schema.org', '@type': t, name: 'X' });
const tag = (t) => `<script type="application/ld+json">${ld(t)}</script>`;
// Angular transfer state as shriramlife.com sends it: API responses are JSON strings holding whole script tags.
const state = JSON.stringify({ 'api/v1/app-settings': JSON.stringify([{ meta: [{ schema: [{ schema_value: tag('WebSite') }, { schema_value: tag('Organization') }] }] }]) }).replace(/</g, '\\u003C').replace(/\//g, '\\u002F');
const angular = `<html><head><title>Blog</title></head><body><script id="ng-state" type="application/json">${state}</script></body></html>`;
const types = (h) => extractPage(h, 'https://x.com/blog').schema.types.sort();

test.afterEach(() => setRenderer(null));

test('schema inside Angular state is found when the page cannot be rendered', async () => {
  assert.deepEqual(types(angular), []); // the original bug: raw HTML shows nothing
  assert.equal(embeddedJsonLd(angular).length, 2);
  const r = await resolveHtml(angular, 'https://x.com/blog');
  assert.equal(r.via, 'embedded');
  assert.deepEqual(types(r.html), ['Organization', 'WebSite']);
});

test('the rendered page wins, including blocks JavaScript builds itself', async () => {
  setRenderer(async () => `<html><head>${tag('WebSite')}${tag('FAQPage')}</head></html>`);
  const r = await resolveHtml(angular, 'https://x.com/blog');
  assert.equal(r.via, 'browser');
  assert.deepEqual(types(r.html), ['FAQPage', 'WebSite']);
});

test('a failing renderer falls back; render:false never opens a browser', async () => {
  let calls = 0;
  setRenderer(async () => { calls++; throw new Error('Timed out'); });
  assert.equal((await resolveHtml(angular, 'https://x.com/')).via, 'embedded');
  assert.equal((await resolveHtml(angular, 'https://x.com/', { render: false })).via, 'embedded');
  assert.equal(calls, 1);
  assert.equal((await resolveHtml('<html><script>app()</script></html>', 'https://x.com/')).via, 'unrendered');
});

test('pages that already have schema in the HTML, or no scripts, are not rendered', async () => {
  setRenderer(async () => { throw new Error('should not be called'); });
  const plain = `<html>${tag('Product')}<script>x()</script></html>`;
  assert.deepEqual(await resolveHtml(plain, 'https://x.com/'), { html: plain, via: 'html' });
  assert.equal(needsRender('<html><p>hi</p></html>'), false);
  const next = `<html>${tag('Product')}<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ seo: JSON.parse(ld('Product')) })}</script></html>`;
  assert.equal(needsRender(next), false); // same block, already in the page
  assert.equal(countJsonLd(next), 1);
});

test('a page that really has no schema stays at zero after rendering', async () => {
  const bare = '<html><body><script>app()</script></body></html>';
  setRenderer(async () => bare);
  assert.deepEqual(await resolveHtml(bare, 'https://x.com/'), { html: bare, via: 'html' });
});
