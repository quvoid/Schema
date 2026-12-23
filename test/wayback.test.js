import test from 'node:test';
import assert from 'node:assert/strict';
const { ready } = await import('./helpers.js'); await ready;
const { firstSaved, olderThanClaimed } = await import('../lib/wayback.js');
const { checkCode } = await import('../lib/jobs.js');

const answer = async (list, fn) => { const real = globalThis.fetch; let n = 0; globalThis.fetch = async () => { const x = list[Math.min(n++, list.length - 1)]; if (x instanceof Error) throw x; return new Response(x.body ?? '', { status: x.status ?? 200 }); }; try { return [await fn(), n]; } finally { globalThis.fetch = real; } };
const ask = () => firstSaved('https://example.com/blog/a', { retryAfter: 1 });

test('Wayback answers: found, never saved, refused, busy then fine, unreadable, offline', async () => {
  const hit = { body: '[["timestamp","original"],["20240224101500","https://example.com/blog/a"]]' };
  assert.deepEqual((await answer([hit], ask))[0], { date: '2024-02-24', link: 'https://web.archive.org/web/20240224101500/https://example.com/blog/a' });
  for (const b of ['', '[]\n']) assert.deepEqual((await answer([{ body: b }], ask))[0], { none: true });
  const [refused, tries] = await answer([{ status: 403 }], ask); assert.ok(refused.error); assert.equal(tries, 1);
  assert.equal((await answer([{ status: 429 }, hit], ask))[0].date, '2024-02-24');
  assert.ok((await answer([{ status: 503 }], ask))[0].error);
  assert.ok((await answer([{ body: '<html>sorry' }], ask))[0].error);
  assert.ok((await answer([new Error('offline')], ask))[0].error);
});

test('only a save clearly before the claimed date counts as older', () => {
  assert.ok(olderThanClaimed('2024-02-24', '2025-04-30'));
  assert.ok(!olderThanClaimed('2025-04-28', '2025-04-30T00:00:00+05:30'));
  assert.ok(!olderThanClaimed('2026-01-01', '2025-04-30')); assert.ok(!olderThanClaimed('2026-01-01', undefined));
});

test('generated code is validated, with blanks kept apart from errors', () => {
  const g = (n) => ({ '@context': 'https://schema.org', '@graph': [{ '@type': 'BlogPosting', headline: 'A', image: ['https://x.com/i.jpg'], datePublished: '2025-01-01', author: { '@type': 'Person', name: 'Asha', url: 'https://x.com/a' }, ...n }] });
  assert.equal(checkCode(g({})).status, 'passed');
  const b = checkCode(g({ datePublished: 'TODO: ISO 8601 publish date' })); assert.deepEqual([b.status, b.blanks, b.errors], ['blanks', 1, 0]);
  const e = checkCode(g({ datePublished: '16 Dec 2026' })); assert.equal(e.status, 'errors'); assert.match(e.issues[0].message, /datePublished/);
});
