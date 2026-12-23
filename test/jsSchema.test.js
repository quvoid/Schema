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
  const words = '<p>' + 'readable words on the page '.repeat(30) + '</p>';
  const plain = `<html><body>${words}${tag('Product')}<script>x()</script></body></html>`;
  assert.equal((await resolveHtml(plain, 'https://x.com/')).via, 'html');
  assert.equal(needsRender('<html><p>hi</p></html>'), false);
  const next = `<html><body>${words}</body>${tag('Product')}<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ seo: JSON.parse(ld('Product')) })}</script></html>`;
  assert.equal(needsRender(next), false); // same block, already in the page
  assert.equal(countJsonLd(next), 1);
});

test('a page that really has no schema stays at zero after rendering', async () => {
  const bare = '<html><body><script>app()</script></body></html>';
  setRenderer(async () => bare);
  assert.deepEqual(await resolveHtml(bare, 'https://x.com/'), { html: bare, via: 'html', checked: true });
});

test('schema that browsers ignore is not counted', () => {
  assert.equal(countJsonLd(`<!-- ${tag('Product')} --><template>${tag('Event')}</template><noscript>${tag('Recipe')}</noscript>${tag('Article')}`), 1);
  assert.deepEqual(types(`<!-- ${tag('Product')} -->${tag('Article')}`), ['Article']);
  for (const t of ['type=application/ld+json', "type='application/ld+json; charset=utf-8'", 'data-x="a>b" TYPE="application/LD+JSON"']) assert.deepEqual(types(`<script ${t}>${ld('Article')}</script>`), ['Article'], t);
  assert.deepEqual(types(`<script type="application/ld+json"><!-- ${ld('Article')} --></script>`), ['Article']);
});

test('HTML-escaped JSON-LD is reported in plain words', () => {
  const { issues } = extractPage(`<script type="application/ld+json">${ld('Article').replace(/"/g, '&quot;')}</script>`, 'https://x.com/').schema;
  assert.match(issues[0].message, /HTML-escaped/);
});

test('schema waiting inside each framework\'s own data', () => {
  const one = (html, t) => { const b = embeddedJsonLd(html); assert.deepEqual(b.map((x) => JSON.parse(x)['@type']), [t]); };
  const oldNg = JSON.stringify({ k: ld('Service') }).replace(/&/g, '&a;').replace(/"/g, '&q;').replace(/'/g, '&s;');
  one(`<script id="serverApp-state" type="application/json">${oldNg}</script>`, 'Service');
  one(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { seo: JSON.parse(ld('Product')) } })}</script>`, 'Product');
  const flight = `5:["$","script",null,{"type":"application/ld+json","dangerouslySetInnerHTML":{"__html":${JSON.stringify(ld('FAQPage'))}}}]\n`;
  one([flight.slice(0, 90), flight.slice(90)].map((x) => `<script>self.__next_f.push(${JSON.stringify([1, x])})</script>`).join(''), 'FAQPage');
  one(`<script>window.__STATE__={"schema":${JSON.stringify(ld('Event'))}};</script>`, 'Event');
  one(`<script>const s=document.createElement('script');s.text=JSON.stringify(${ld('Recipe')});</script>`, 'Recipe');
  assert.deepEqual(embeddedJsonLd('<script>var a = {"@context": broken</script><script>"@context schema.org</script>'), []);
});
