// Author and organization typed by the user, checked before they go into any code.
export const EMPTY_DETAILS = { authorType: 'Person', authorName: '', authorUrl: '', orgName: '', orgUrl: '', orgLogo: '', keepAuthors: false };

/** "acme.com/team" → "https://acme.com/team"; null when it isn't a web address. */
export function webUrl(v) {
  const s = String(v || '').trim();
  if (!s) return '';
  if (/\s/.test(s) || (/^[a-z][\w+.-]*:/i.test(s) && !/^https?:\/\//i.test(s) && !/^[\w.-]+\.[a-z]{2,}:\d+/i.test(s))) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return /\.[a-z]{2,}$/i.test(u.hostname) ? u.href : null;
  } catch { return null; }
}

export function detailsErrors(d) {
  const out = {};
  for (const k of ['authorUrl', 'orgUrl', 'orgLogo']) if (webUrl(d[k]) === null) out[k] = "That isn't a full web address, so it won't be used.";
  if (d.authorUrl && !out.authorUrl && !d.authorName.trim()) out.authorUrl = 'Add the author name too.';
  return out;
}

/** What the generator receives; empty and invalid values are left out. */
export function cleanDetails(d) {
  const name = d.authorName.trim();
  const org = { name: d.orgName.trim(), url: webUrl(d.orgUrl) || '', logo: webUrl(d.orgLogo) || '' };
  return {
    author: name ? { type: d.authorType, name, url: webUrl(d.authorUrl) || '' } : null,
    org: org.name || org.url || org.logo ? org : null,
    keepAuthors: !!d.keepAuthors,
  };
}
