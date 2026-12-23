import test from 'node:test';
import assert from 'node:assert/strict';
process.env.ALLOW_PRIVATE = '1'; process.env.RETRY_PAUSE_MS = '10'; process.env.RENDER_CONCURRENCY = '6';
const { ready } = await import('./helpers.js'); await ready;
const { startSite, PAGES } = await import('./fixtures-js.js');
const { createJob } = await import('../lib/jobs.js');
const { setRenderer } = await import('../lib/jsSchema.js');
const { renderUrl, chromePath, closeBrowser } = await import('../lib/render.js');

test('JavaScript traps, in a real browser', { skip: !chromePath() && 'no Chrome installed', timeout: 90000 }, async () => {
  const site = await startSite(); let opened = [];
  setRenderer((u) => { opened.push(new URL(u).pathname); return renderUrl(u); });
  try {
    const job = await createJob({ mode: 'urls', urls: [...Object.keys(PAGES), '/refused'].map((p) => site.base + p), concurrency: 10 });
    while (!['done', 'failed'].includes(job.phase)) await new Promise((r) => setTimeout(r, 50));
    const r = Object.fromEntries(job.results.map((x) => [new URL(x.url).pathname, x]));
    const flags = (p) => (r[p].review || []).map((f) => f.code);
    const has = (p, t) => assert.ok(r[p].existingTypes?.includes(t), `${p}: ${r[p].error || r[p].existingTypes}`);
    has('/spa', 'BlogPosting'); assert.equal(r['/spa'].title, 'What is IPO');
    assert.equal(r['/spa-no-schema'].schemaVia, 'browser'); assert.equal(r['/spa-no-schema'].status, 'none');
    has('/raf', 'Product'); has('/two-steps', 'Organization'); has('/two-steps', 'FAQPage'); has('/never-loads', 'Event'); has('/alert', 'Course'); has('/target', 'Recipe');
    assert.deepEqual(r['/js-redirect'].existingTypes, []); assert.ok(flags('/js-redirect').includes('js-redirect'));
    assert.match(r['/challenge'].error, /refuses automated/); assert.match(r['/refused'].error, /refuses automated/);
    assert.ok(flags('/missing').includes('soft-404'));
    assert.ok(r['/noindex'].noindex); assert.ok(flags('/noindex').includes('js-noindex'));
    assert.equal(r['/plain'].status, 'none'); assert.ok(!flags('/plain').some((f) => f.startsWith('js-')));
    // Half-server, half-JavaScript schema: every page of the template gets opened once one gains something…
    for (let i = 1; i <= 5; i++) { has(`/blog/post-${i}`, 'BlogPosting'); has(`/blog/post-${i}`, 'Organization'); }
    // …and only three are opened when none does.
    assert.equal(opened.filter((p) => p.startsWith('/news/')).length, 3);
  } finally { setRenderer(null); closeBrowser(); site.close(); }
});
