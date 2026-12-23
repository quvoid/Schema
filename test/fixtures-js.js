// A small site where every page has its own JavaScript trap.
import http from 'node:http';
const ld = (t, extra = {}) => JSON.stringify({ '@context': 'https://schema.org', '@type': t, name: 'X', ...extra });
const tag = (t) => `<script type="application/ld+json">${ld(t)}</script>`;
const add = (t) => `(()=>{const s=document.createElement('script');s.type='application/ld+json';s.textContent=${JSON.stringify(ld(t))};document.head.append(s)})()`;
const text = `<p>${'Plenty of readable words on this page for people. '.repeat(20)}</p>`;
const page = (title, body, head = '') => `<!doctype html><html><head><title>${title}</title>${head}</head><body>${body}</body></html>`;
export const PAGES = {
  '/': page('Home', `<h1>Home</h1>${text}`),
  '/spa': page('App', `<div id="root"></div><script>setTimeout(()=>{document.title='What is IPO';document.getElementById('root').innerHTML='<h1>What is IPO</h1>'+${JSON.stringify(text)};${add('BlogPosting')}},900)</script>`),
  '/spa-no-schema': page('App', `<div id="root"></div><script>setTimeout(()=>{document.getElementById('root').innerHTML='<h1>Real heading</h1>'+${JSON.stringify(text)}},700)</script>`),
  '/raf': page('T', `<h1>T</h1>${text}<script>requestAnimationFrame(()=>requestAnimationFrame(()=>{${add('Product')}}))</script>`),
  '/two-steps': page('T', `<h1>T</h1>${text}<script>setTimeout(()=>{${add('Organization')}},200);setTimeout(()=>{${add('FAQPage')}},2300)</script>`),
  '/never-loads': page('T', `<h1>T</h1>${text}<img src="/hang"><script>setTimeout(()=>{${add('Event')}},800)</script>`),
  '/js-redirect': page('Moving', `${text}<script>setTimeout(()=>location.replace('/target'),300)</script>`),
  '/target': page('Target', `<h1>Target</h1>${text}<script>setTimeout(()=>{${add('Recipe')}},200)</script>`),
  '/alert': page('T', `<h1>T</h1>${text}<script>setTimeout(()=>{alert('Hello');${add('Course')}},300)</script>`),
  '/challenge': page('Just a moment...', '<p>Checking your browser</p><script>1</script>'),
  '/missing': page('Shop', `<div id="r"></div><script>setTimeout(()=>{document.getElementById('r').innerHTML='<h1>Page not found</h1><p>${'Try the menu to find something else on the site. '.repeat(12)}</p>'},300)</script>`),
  '/noindex': page('T', `<h1>T</h1>${text}<script>setTimeout(()=>{document.querySelector('meta[name=robots]').remove();${add('Service')}},300)</script>`, '<meta name="robots" content="noindex">'),
  '/plain': page('T', `<h1>T</h1>${text}<script>1</script>`),
};
for (let i = 1; i <= 5; i++) PAGES[`/blog/post-${i}`] = page(`Post ${i}`, `<h1>Post ${i}</h1>${text}<script>setTimeout(()=>{${add('BlogPosting')}},300)</script>`, tag('Organization'));
for (let i = 1; i <= 6; i++) PAGES[`/news/item-${i}`] = page(`Item ${i}`, `<h1>Item ${i}</h1>${text}<script>1</script>`, tag('Organization'));
export async function startSite(port = 0) {
  const srv = http.createServer((q, s) => {
    if (q.url === '/hang') return; // never answers
    if (q.url === '/refused') { s.writeHead(403, { 'content-type': 'text/html' }).end(page('403 Forbidden', '<h1>Forbidden</h1>')); return; }
    const p = PAGES[q.url];
    s.writeHead(p ? 200 : 404, { 'content-type': 'text/html' }).end(p || 'no');
  });
  await new Promise((r) => srv.listen(port, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${srv.address().port}`, close: () => { srv.closeAllConnections(); srv.close(); } };
}
