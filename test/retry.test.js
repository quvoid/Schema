import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
process.env.ALLOW_PRIVATE = '1'; process.env.RETRY_PAUSE_MS = '10';
const { createJob } = await import('../lib/jobs.js');

test('busy pages get a second try; real errors do not; every URL is reported once', async () => {
  const hits = {};
  const srv = http.createServer((q, s) => {
    hits[q.url] = (hits[q.url] || 0) + 1;
    const code = q.url === '/slow' && hits[q.url] === 1 ? 503 : q.url === '/down' ? 503 : q.url === '/gone' ? 404 : 200;
    s.writeHead(code, { 'content-type': 'text/html' }).end('<html><title>Page</title><p>hello</p></html>');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const job = await createJob({ mode: 'urls', urls: ['/ok', '/slow', '/gone', '/down'].map((p) => base + p) });
    while (!['done', 'failed'].includes(job.phase)) await new Promise((r) => setTimeout(r, 10));
    const by = Object.fromEntries(job.results.map((r) => [new URL(r.url).pathname, r]));
    assert.equal(job.results.length, 4); assert.equal(job.done, 4);
    assert.notEqual(by['/slow'].status, 'error');
    assert.equal(by['/gone'].error, 'HTTP 404'); assert.equal(hits['/gone'], 1);
    assert.equal(by['/down'].error, 'HTTP 503 (tried twice)'); assert.equal(hits['/down'], 2);
  } finally { srv.close(); }
});

test('a page whose schema was missed is looked at again, and never called "No schema" unchecked (shriramlife.com)', async () => {
  const { setRenderer } = await import('../lib/jsSchema.js');
  const ld = JSON.stringify({ '@context': 'https://schema.org', '@type': 'Organization', name: 'X' });
  const doc = (extra = '') => `<html><title>Page</title><p>${'some words here '.repeat(40)}</p>${extra}<script>go()</script></html>`;
  const state = `<script id="ng-state" type="application/json">${JSON.stringify({ s: ld })}</script>`;
  const PAGES = { '/early': doc(state), '/always-early': doc(state), '/broken': doc(), '/recovers': doc(), '/slow-no-schema': doc(), '/none': doc() };
  const srv = http.createServer((q, s) => s.writeHead(200, { 'content-type': 'text/html' }).end(PAGES[q.url] || doc()));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`; const seen = {};
  const done = doc(`<script type="application/ld+json">${ld}</script>`);
  setRenderer(async (url) => {
    const p = new URL(url).pathname; const n = seen[p] = (seen[p] || 0) + 1;
    if (p === '/broken' || (p === '/recovers' && n === 1)) throw new Error('No tab');
    if ((p === '/early' && n === 2) || p === '/recovers') return { html: done, url, settled: true };
    return { html: PAGES[p] || doc(), url, settled: p !== '/slow-no-schema' };
  });
  try {
    const job = await createJob({ mode: 'urls', urls: Object.keys(PAGES).map((p) => base + p) });
    while (!['done', 'failed'].includes(job.phase)) await new Promise((r) => setTimeout(r, 10));
    const by = Object.fromEntries(job.results.map((r) => [new URL(r.url).pathname, r]));
    assert.equal(job.results.length, 6);
    assert.deepEqual([by['/early'].schemaVia, by['/early'].existingTypes], ['browser', ['Organization']]);
    assert.deepEqual([by['/always-early'].schemaVia, by['/always-early'].existingTypes], ['embedded', ['Organization']]);
    assert.equal(by['/recovers'].schemaVia, 'browser');
    assert.equal(by['/broken'].status, 'error'); assert.match(by['/broken'].error, /couldn't be checked \(tried twice\)/);
    assert.equal(by['/slow-no-schema'].status, 'none'); assert.ok(by['/slow-no-schema'].review.some((f) => f.code === 'js-unchecked'));
    assert.equal(by['/none'].status, 'none'); assert.equal(seen['/none'], 1); assert.ok(!by['/none'].review.some((f) => f.code === 'js-unchecked'));
  } finally { setRenderer(null); srv.close(); }
});
