import dns from 'node:dns/promises';
import net from 'node:net';
import zlib from 'node:zlib';

const UA = process.env.USER_AGENT ||
  'Mozilla/5.0 (compatible; BulkSchemaAuditor/1.0; +structured-data audit)';

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224;
  }
  const v = ip.toLowerCase();
  if (v === '::1' || v === '::') return true;
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}

// Blocks requests to internal networks (SSRF) unless ALLOW_PRIVATE=1.
async function assertPublic(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) URLs are allowed');
  if (process.env.ALLOW_PRIVATE === '1') return;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  let addrs;
  try {
    addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`DNS lookup failed for ${host}`);
  }
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Blocked: private/internal address');
}

function decodeBody(buf, contentType) {
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    try { buf = zlib.gunzipSync(buf); } catch { /* not really gzip */ }
  }
  let charset = (/charset=["']?([\w-]+)/i.exec(contentType || '') || [])[1];
  if (!charset) {
    const head = buf.subarray(0, 4096).toString('latin1');
    charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(head) || [])[1];
  }
  charset = (charset || 'utf-8').toLowerCase();
  if (charset === 'utf-8' || charset === 'utf8') return buf.toString('utf8');
  try { return new TextDecoder(charset).decode(buf); } catch { return buf.toString('utf8'); }
}

/**
 * Fetch a URL with manual redirect handling (each hop is SSRF-checked),
 * a timeout and a response size cap.
 */
export async function fetchUrl(url, { timeout = 15000, maxBytes = 5_000_000, accept } = {}) {
  let current = url;
  for (let hop = 0; hop < 7; hop++) {
    await assertPublic(current);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    let res;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: {
          'user-agent': UA,
          accept: accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.8',
        },
      });
    } catch (e) {
      clearTimeout(timer);
      if (e.name === 'AbortError') throw new Error('Timed out');
      throw new Error(e.cause?.code || e.cause?.message || e.message);
    }

    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      clearTimeout(timer);
      try { await res.body?.cancel(); } catch { /* ignore */ }
      current = new URL(loc, current).href;
      continue;
    }

    const chunks = [];
    let size = 0;
    try {
      if (res.body) {
        for await (const chunk of res.body) {
          size += chunk.length;
          chunks.push(chunk);
          if (size > maxBytes) break; // keep what we have
        }
      }
    } catch (e) {
      clearTimeout(timer);
      if (!chunks.length) throw new Error(e.name === 'AbortError' ? 'Timed out' : e.message);
    }
    clearTimeout(timer);

    const contentType = res.headers.get('content-type') || '';
    return {
      status: res.status,
      ok: res.ok,
      url: current,
      contentType,
      headers: res.headers,
      text: decodeBody(Buffer.concat(chunks), contentType),
      truncated: size > maxBytes,
    };
  }
  throw new Error('Too many redirects');
}

/** Run `fn` over `items` with at most `limit` in flight. */
export async function pool(items, limit, fn, shouldStop = () => false) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length && !shouldStop()) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}
