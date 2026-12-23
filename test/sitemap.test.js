import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
process.env.ALLOW_PRIVATE = '1';
const { discoverUrls } = await import('../lib/sitemap.js');

const urls = (b, p, n) => Array.from({ length: n }, (_, i) => `${b}/${p}-${i}`);
const set = (l) => `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${l.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
/** routes(base) → { path: body | [status, body] | fn } */
async function site(routes, input = '', opts = {}) {
  let map; const hits = {};
  const srv = http.createServer((q, s) => {
    hits[q.url] = (hits[q.url] || 0) + 1;
    let r = map[q.url]; if (typeof r === 'function') r = r(hits[q.url]);
    const [code, body] = r == null ? [404, 'no'] : Array.isArray(r) ? r : [200, r];
    s.writeHead(code, { 'content-type': q.url.endsWith('.xml') ? 'application/xml' : 'text/html' }).end(body);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const b = `http://127.0.0.1:${srv.address().port}`;
  map = { '/': '<html><h1>Home</h1></html>', ...routes(b) };
  // resolveOrigin tries https first; the test server only speaks http, so give it the full origin.
  try { return { b, hits, ...(await discoverUrls(b + input, { max: 500, ...opts })) }; } finally { srv.closeAllConnections(); srv.close(); }
}

test('sitemaps listed among normal pages are followed (hdfcsec.com)', async () => {
  const r = await site((b) => ({ '/robots.txt': `Sitemap: ${b}/sitemap.xml`, '/sitemap.xml': set([b, `${b}/stocksitemap.xml`, `${b}/blogsitemap.xml`, `${b}/contact-us`, `${b}/home/dictionary/%7Bid%7D`]),
    '/stocksitemap.xml': set(urls(b, 'stock', 60)), '/blogsitemap.xml': set(urls(b, 'blog/post', 40)) }));
  assert.equal(r.info.totalFound, 102); // 60 + 40 + contact + home, no {id} template
  assert.ok(!r.urls.some((u) => /\.xml|%7B/.test(u))); assert.equal(new Set(r.urls).size, 102);
});

test('nested indexes, gzip, prefixes, relative and CDATA addresses, image files', async () => {
  const r = await site((b) => ({ '/sitemap.xml': `<sitemapindex><sitemap><loc>/a.xml</loc></sitemap><sitemap><loc>${b}/sub-index.xml</loc></sitemap><sitemap><loc>${b}/sitemap.xml</loc></sitemap></sitemapindex>`,
    '/a.xml': `<sm:urlset xmlns:sm="x">${urls(b, 'p', 30).map((u) => `<sm:url><sm:loc><![CDATA[${u}]]></sm:loc><image:image><image:loc>${b}/img</image:loc></image:image></sm:url>`).join('')}</sm:urlset>`,
    '/sub-index.xml': `<sitemapindex><sitemap><loc>${b}/z.xml.gz</loc></sitemap></sitemapindex>`, '/z.xml.gz': zlib.gzipSync(set(urls(b, 'z', 30))) }));
  assert.equal(r.info.totalFound, 61); assert.ok(!r.urls.some((u) => u.endsWith('/img')));
});

test('a sitemap that hiccups is tried again; one that stays broken is reported', async () => {
  const r = await site((b) => ({ '/robots.txt': `Sitemap: ${b}/one.xml\nSitemap: ${b}/two.xml\nSitemap: ${b}/gone.xml`, '/one.xml': (n) => (n === 1 ? [503, ''] : set(urls(b, 'one', 60))), '/two.xml': set(urls(b, 'two', 5)) }));
  assert.equal(r.info.totalFound, 66); assert.equal(r.info.failed, 1);
});

test('robots.txt naming only a small sitemap does not hide the main one', async () => {
  const r = await site((b) => ({ '/robots.txt': `Sitemap: ${b}/video.xml`, '/video.xml': set(urls(b, 'video', 3)), '/sitemap.xml': set(urls(b, 'page', 80)) }));
  assert.equal(r.info.totalFound, 84);
});

test('a sitemap with a handful of pages is completed by following links', async () => {
  const r = await site((b) => ({ '/sitemap.xml': set([b, `${b}/contact`]), '/': `<html>${urls('', 'a', 20).map((u) => `<a href="${u}">x</a>`).join('')}<a href="/contact/">c</a></html>`, '/a-0': '<a href="/deep">d</a>' }));
  assert.equal(r.info.totalFound, 23); assert.equal(r.info.notInSitemap, 21); assert.ok(r.urls.some((u) => u.endsWith('/deep')));
});

test('a section keeps only its own pages, from every sitemap', async () => {
  const r = await site((b) => ({ '/robots.txt': `Sitemap: ${b}/sitemap.xml`, '/blog': '<h1>Blog</h1>', '/sitemap.xml': set([`${b}/other`, `${b}/blogsitemap.xml`]), '/blogsitemap.xml': set([...urls(b, 'blog/p', 70), ...urls(b, 'news/n', 9)]) }), '/blog');
  assert.equal(r.info.totalFound, 71); assert.ok(r.urls.every((u) => new URL(u).pathname.startsWith('/blog')));
});

test('a site that refuses us gives a clear error, not a one-page audit (hdfcbank.com)', async () => {
  const no = [403, '<html><title>ERROR: The request could not be satisfied</title><h1>403 ERROR</h1></html>'];
  await assert.rejects(site(() => ({ '/': no, '/robots.txt': no, '/sitemap.xml': no })), /refuses automated checks/);
  // Homepage refused but the sitemap readable: carry on with the sitemap.
  const r = await site((b) => ({ '/': no, '/sitemap.xml': set(urls(b, 'p', 60)) }));
  assert.equal(r.info.totalFound, 61);
});
