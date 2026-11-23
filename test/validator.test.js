import test from 'node:test';
import assert from 'node:assert/strict';
import { ready } from './helpers.js';
import { validateBlocks } from '../lib/vocab.js';
import { blocksFromSnippet } from '../lib/structured.js';

await ready;
const run = (obj) => validateBlocks(blocksFromSnippet(typeof obj === 'string' ? obj : JSON.stringify(obj)));
const messages = (r) => JSON.stringify(r);

test('valid Organization has no errors', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'Organization', name: 'Acme', url: 'https://acme.test/', logo: 'https://acme.test/l.png', sameAs: ['https://x.com/acme'] });
  assert.equal(r.errors, 0);
});

test('unknown type gets a suggestion', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'Prodcut', name: 'x' });
  assert.ok(r.errors >= 1);
  assert.match(messages(r), /Did you mean \\"Product\\"/);
});

test('misspelled property is flagged with suggestion', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'Product', name: 'x', colour: 'red', offers: { '@type': 'Offer', price: 1, priceCurrency: 'USD' } });
  assert.match(messages(r), /colour.*Did you mean \\"color\\"/);
});

test('property not valid for the type', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'Person', name: 'Jo', price: 10 });
  assert.match(messages(r), /not recognized by schema.org for an object of type Person/);
});

test('wrong nested type', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'Product', name: 'x', offers: { '@type': 'Person', name: 'y' } });
  assert.match(messages(r), /not a valid type for the property offers/);
});

test('enumeration values', () => {
  const ok = run({ '@context': 'https://schema.org', '@type': 'Offer', availability: 'https://schema.org/InStock', price: 1, priceCurrency: 'USD' });
  assert.doesNotMatch(messages(ok), /not a valid value/);
  const bad = run({ '@context': 'https://schema.org', '@type': 'Offer', availability: 'Instock', price: 1, priceCurrency: 'USD' });
  assert.match(messages(bad), /not a valid value for \\"availability\\"/);
});

test('invalid date is an error, ISO date is fine', () => {
  assert.match(messages(run({ '@context': 'https://schema.org', '@type': 'Event', name: 'E', startDate: 'next friday', location: 'X' })), /Invalid value/);
  assert.doesNotMatch(messages(run({ '@context': 'https://schema.org', '@type': 'Event', name: 'E', startDate: '2025-06-01T19:00:00+01:00', location: 'X' })), /Invalid value/);
});

test('missing @context is an error; query-input annotation is allowed', () => {
  assert.match(messages(run({ '@type': 'Thing', name: 'x' })), /@context/);
  const r = run({ '@context': 'https://schema.org', '@type': 'WebSite', name: 'S', url: 'https://s.test/', potentialAction: { '@type': 'SearchAction', target: 'https://s.test/?q={q}', 'query-input': 'required name=q' } });
  assert.equal(r.errors, 0);
});

test('broken JSON is reported as a parse error', () => {
  const r = run('{"@context": "https://schema.org", "@type": ');
  assert.equal(r.parseErrors.length, 1);
});

test('microdata is parsed and validated', () => {
  const r = run('<div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Shoe</span><div itemprop="offers" itemscope itemtype="https://schema.org/Offer"><meta itemprop="price" content="10"><meta itemprop="priceCurrency" content="USD"><link itemprop="availability" href="https://schema.org/InStock"></div></div>');
  assert.equal(r.items[0].format, 'Microdata');
  assert.equal(r.items[0].type, 'Product');
  assert.equal(r.errors, 0);
});

test('ProductGroup without offers is only a warning', () => {
  const r = run({ '@context': 'https://schema.org', '@type': 'ProductGroup', name: 'Range', hasVariant: [{ '@type': 'Product', name: 'A' }] });
  assert.equal(r.errors, 0);
  assert.match(messages(r), /eligible for Google product rich results/);
});
