// Surface unexpected errors to the user instead of failing silently.
export function showFatal(msg) {
  // Plain inline styles: this must work even if the UI bundle failed to load.
  let bar = document.getElementById('fatalBar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'fatalBar'; bar.setAttribute('role', 'alert');
    bar.style.cssText = 'background:#ffe0ec;color:#17181c;padding:10px 16px;font:600 14px system-ui,sans-serif;border-bottom:1px solid #ffafcc';
    document.body.prepend(bar);
  }
  bar.textContent = msg;
}
window.addEventListener('unhandledrejection', (e) => showFatal(`Something went wrong: ${e.reason?.message || e.reason}`));
window.addEventListener('error', (e) => showFatal(`Something went wrong: ${e.message}`));
