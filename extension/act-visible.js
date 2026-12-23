// Loaded only while a scan runs, only on the site being scanned, and only acts in
// hidden tabs. Hidden tabs never run requestAnimationFrame, which some libraries
// (React Helmet, for one) use to add their schema to the page.
if (document.visibilityState === 'hidden') {
  window.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
  window.cancelAnimationFrame = (id) => clearTimeout(id);
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
}
