// Browser/extension implementation of http.js (same exports). Requests run
// from the extension with no cookies, a timeout and a response size cap.

const DEFAULT_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';

async function readCapped(res, maxBytes) {
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks = []; let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); size += value.length;
    if (size > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } break; }
  }
  const out = new Uint8Array(size); let o = 0;
  for (const c of chunks) { out.set(c.subarray(0, Math.min(c.length, size - o)), o); o += c.length; }
  return out;
}

async function gunzip(bytes) {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return bytes; }
}

function decodeBytes(bytes, contentType) {
  let charset = (/charset=["']?([\w-]+)/i.exec(contentType || '') || [])[1];
  if (!charset) charset = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096))) || [])[1];
  try { return new TextDecoder(charset || 'utf-8').decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); }
}

export async function fetchUrl(url, { timeout = 15000, maxBytes = 5_000_000, accept } = {}) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Only http(s) URLs are allowed');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal, credentials: 'omit', redirect: 'follow', headers: { accept: accept || DEFAULT_ACCEPT } });
    let bytes = await readCapped(res, maxBytes);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = await gunzip(bytes);
    const contentType = res.headers.get('content-type') || '';
    return { status: res.status, ok: res.ok, url: res.url || url, contentType, headers: res.headers, text: decodeBytes(bytes, contentType), truncated: bytes.length > maxBytes };
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Timed out');
    throw new Error(/Failed to fetch/i.test(e.message) ? 'Network error (blocked, offline or no access to this site)' : e.message);
  } finally { clearTimeout(timer); }
}

export async function pool(items, limit, fn, shouldStop = () => false) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length && !shouldStop()) { const idx = i++; await fn(items[idx], idx); }
  });
  await Promise.all(workers);
}
