// First time the Internet Archive's Wayback Machine saved a page. That proves the
// page existed by then; it is not the publish date (the first save can be years later).
import { fetchUrl } from './http.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {{date: string, link: string} | {none: true} | {error: string}} */
export async function firstSaved(url, { retryAfter = 4000 } = {}) {
  const q = `https://web.archive.org/cdx/search/cdx?output=json&fl=timestamp,original&filter=statuscode:200&limit=1&url=${encodeURIComponent(url.split('#')[0])}`;
  for (let attempt = 0; ; attempt++) {
    let res;
    try { res = await fetchUrl(q, { accept: 'application/json,*/*', timeout: 25000 }); } catch (e) {
      if (attempt) return { error: /timed out/i.test(e.message) ? 'The Wayback Machine took too long to answer' : "Couldn't reach the Wayback Machine" };
      await sleep(retryAfter); continue;
    }
    if (res.status === 403) return { error: 'The Wayback Machine has no public record for this site' };
    if (!res.ok) {
      if (attempt) return { error: res.status === 429 ? 'The Wayback Machine is busy. Try again in a few minutes' : `The Wayback Machine answered HTTP ${res.status}` };
      await sleep(res.status === 429 ? retryAfter * 3 : retryAfter); continue;
    }
    let rows;
    try { rows = JSON.parse(res.text.trim() || '[]'); } catch { return { error: "Couldn't read the Wayback Machine's answer" }; }
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(rows[1]?.[0] || '');
    return m ? { date: `${m[1]}-${m[2]}-${m[3]}`, link: `https://web.archive.org/web/${rows[1][0]}/${rows[1][1] || url}` } : { none: true };
  }
}

/** Saved clearly before it says it was published (a week's slack for time zones and scheduled posts). */
export function olderThanClaimed(saved, published) {
  return !!saved && !!published && Date.parse(published.slice(0, 10)) - Date.parse(saved) > 7 * 864e5;
}
