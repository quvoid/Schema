// Runs inside the opened page, in both the extension and headless Chrome, so it
// can't use anything from outside its own body. Waits until the page's schema
// stops changing, then returns the finished HTML and the address it ended up at.
// settled: false = time ran out first, so "no schema" can't be trusted.
export async function readWhenSettled(maxMs) {
  const size = () => [...document.querySelectorAll('script[type^="application/ld+json" i]')].reduce((n, s) => n + 1 + s.textContent.length, 0);
  const start = Date.now();
  let last = size(); let since = start; let settled = false;
  while (Date.now() - start < maxMs) {
    await new Promise((r) => setTimeout(r, 400));
    const now = size();
    if (now !== last) { last = now; since = Date.now(); }
    const quiet = Date.now() - since;
    // Ad and tracking scripts can keep a page loading forever, so "loaded" isn't required after 7s.
    // No schema yet: give scripts a fair chance before concluding there is none.
    if (last ? quiet >= 2500 && (document.readyState === 'complete' || Date.now() - start >= 7000) : document.readyState === 'complete' && quiet >= 6000) { settled = true; break; }
  }
  return { html: document.documentElement.outerHTML, url: location.href, settled };
}
