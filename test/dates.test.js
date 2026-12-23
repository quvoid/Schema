import test from 'node:test';
import assert from 'node:assert/strict';
import { toIso, findDates } from '../lib/dates.js';
import { extractPage } from '../lib/extract.js';
import { articleFacts } from '../lib/analyze.js';

const run = (body, { ld = [], head = '', url = 'https://x.com/blog/a', lang = '' } = {}) => {
  const html = `<html${lang ? ` lang="${lang}"` : ''}><head><title>My long post title</title>${head}${ld.map((o) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...o })}</script>`).join('')}</head><body>${body}</body></html>`;
  return articleFacts(html, url, extractPage(html, url));
};
const pm = (r) => [r.published?.value ?? null, r.modified?.value ?? null];
const H = '<h1>My long post title</h1>';

test('formats seen on real blogs keep their own day', () => {
  const cases = { '9-July-2021': '2021-07-09', '22-12-2026': '2026-12-22', '01st December 2026': '2026-12-01', 'Oct. 24, 2026': '2026-10-24', '1st of May 2024': '2024-05-01',
    '16 Dec 2026': '2026-12-16', '2026/12/16': '2026-12-16', 'Wed, 05 Apr 2026 10:00:00 GMT': '2026-04-05', 'March 2024': '', '31 Feb 2024': '', '0001-01-01T00:00:00Z': '', '2024': '' };
  for (const [k, v] of Object.entries(cases)) assert.equal(toIso(k), v, k);
});

test('05/04/2026 is only read when the page says which way round it is', () => {
  assert.equal(toIso('05/04/2026'), '');
  assert.equal(pm(run(`${H}<p>Published on 05/04/2026</p>`))[0], null);
  assert.equal(pm(run(`${H}<p>Published on 05/04/2026</p>`, { url: 'https://x.co.in/blog/a' }))[0], '2026-04-05');
  assert.equal(pm(run(`${H}<p>Published on 05/04/2026</p>`, { lang: 'en-US' }))[0], '2026-05-04');
  assert.equal(pm(run(`${H}<p>Published on 05/04/2026</p><p>Updated on 22/04/2026</p>`))[0], '2026-04-05');
});

test('dates beside the title without a label', () => {
  assert.deepEqual(pm(run(`${H}<p>Author: Emily Parsons</p><p>31st March 2020</p>`)), ['2020-03-31', null]);
  assert.deepEqual(pm(run(`<span>December 22, 2025</span>${H}<p>Text</p>`)), ['2025-12-22', null]);
  assert.deepEqual(pm(run(`${H}<span>Asha Rao</span><span>12:05 PM PDT · October 28, 2025</span>`)), ['2025-10-28', null]);
  assert.deepEqual(pm(run(`${H}<div>Last Updated:</div><div>14 Dec 2025</div>`)), [null, '2025-12-14']);
});

test('dates that are about something else are ignored', () => {
  for (const b of ['<p>The new rule was released on 5 March 2020 by the council.</p>', '<p>GST changed from 22 September 2025, as notified.</p>', '<div>Website last updated on 24th December 2025</div>',
    '<span>Incorporation Date</span><span>18 Oct 2021</span>', '<h2>Related</h2><div>Read more</div><div>03 Dec 2025</div><div>17 Nov 2025</div>']) assert.deepEqual(pm(run(H + b)), [null, null], b);
  assert.deepEqual(pm(run(H, { ld: [{ '@type': 'Review', datePublished: '2020-01-01' }] })), [null, null]);
  assert.deepEqual(pm(run(H, { head: '<meta property="article:published_time" content="0001-01-01T00:00:00Z">' })), [null, null]);
});

test('schema stamped with the current time loses to the date readers see', () => {
  const r = run(`${H}<p>9-July-2021 |</p>`, { ld: [{ '@type': 'Article', headline: 'My long post title', datePublished: '2026-01-02T10:00:00+05:30' }] });
  assert.equal(r.published.value, '2021-07-09');
  assert.deepEqual(r.dateConflict, ['2021-07-09', '2026-01-02']);
});

test('related posts marked up as articles do not lend their dates', () => {
  const ld = [{ '@type': 'BlogPosting', headline: 'Another post', url: 'https://x.com/blog/b', datePublished: '2019-01-01' }, { '@type': 'BlogPosting', headline: 'My long post title', url: 'https://x.com/blog/a', datePublished: '2025-02-03', dateModified: '2025-03-04' }];
  assert.deepEqual(pm(run(H, { ld })), ['2025-02-03', '2025-03-04']);
});

test('the same moment in two time zones is not a conflict', () => {
  const r = run(H, { ld: [{ '@type': 'Article', datePublished: '2025-12-06T18:30:00Z' }, { '@type': 'BlogPosting', datePublished: '2025-12-07T00:00:00+05:30' }] });
  assert.equal(r.dateConflict, null);
});

test('authors: labels are trimmed, handles and site names are not people', () => {
  const by = (b, head = '') => run(H + b, { head }).byline?.name ?? null;
  assert.equal(by('<div class="author">Written by: Basha Coleman</div>'), 'Basha Coleman');
  assert.equal(by('<p>Text</p>', '<meta name="twitter:creator" content="@Moz">'), null);
  assert.equal(by('<p>Author: Emily Parsons</p><p>31st March 2020</p>', '<meta property="og:site_name" content="Slack"><meta name="author" content="Slack">'), 'Emily Parsons');
  assert.equal(by('<div class="author-select">Gender</div>'), null);
});
