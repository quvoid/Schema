// Small, dependency-free HTML helpers. Regex-based on purpose: we only need
// shallow signals (meta tags, scripts, headings, links), not a full DOM.

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®',
  trade: '™', laquo: '«', raquo: '»', middot: '·', bull: '•', euro: '€', pound: '£',
  yen: '¥', cent: '¢', times: '×', deg: '°',
};

export function decode(s = '') {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(cp); } catch { return m; }
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function parseAttrs(tag) {
  const attrs = {};
  const inner = tag.replace(/^<\s*[\w:-]+/, '').replace(/\/?>$/, '');
  const re = /([^\s=<>\/"']+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let m;
  while ((m = re.exec(inner))) {
    const k = m[1].toLowerCase();
    if (!(k in attrs)) attrs[k] = decode(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return attrs;
}

export function stripTags(html = '') {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

/**
 * <script> tags a browser would really use: not the ones inside comments,
 * <template>, <noscript> or <textarea>.
 */
export function scripts(html) {
  const out = [];
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(template|noscript|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (m[3] !== undefined) out.push({ attrs: m[2], body: m[3], index: m.index });
  }
  return out;
}

export function openTags(html, name) {
  return html.match(new RegExp(`<${name}\\b[^>]*>`, 'gi')) || [];
}

export function truncate(s = '', n = 160) {
  s = String(s).trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.6 ? cut.slice(0, sp) : cut) + '…';
}

export function absUrl(href, base) {
  if (!href) return null;
  href = href.trim();
  if (!href || /^(javascript|data|mailto|tel|#)/i.test(href)) return null;
  try {
    const u = new URL(href, base);
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    return u.href;
  } catch { return null; }
}

export function titleCase(s = '') {
  return s.replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }
