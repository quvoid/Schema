// One API for both hosts: the Node server (fetch /api/...) or the extension's
// local backend (installed on globalThis by extension/backend.js).
export async function api(path, body, method = body ? 'POST' : 'GET') {
  if (globalThis.schemaBackendFull) return globalThis.schemaBackendFull(path, body || {}, method);
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Extension-only helpers (current tab, settings, open full app); null on the web. */
export const ext = () => globalThis.schemaExt || null;

export function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export async function copyText(text) {
  await navigator.clipboard.writeText(text);
}
