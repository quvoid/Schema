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
