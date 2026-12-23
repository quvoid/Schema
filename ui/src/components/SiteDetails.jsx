// "Author & organization": typed once, used in the generated code of every page.
import { useEffect, useState } from 'react';
import { Building2, UserRound, Check } from 'lucide-react';
import { Card, Field, Input, Segmented, Checkbox, Tag, Button } from './ui.jsx';
import { cleanDetails, detailsErrors, EMPTY_DETAILS } from '../lib/details.js';

const keyFor = (site) => `schema-studio:details:${site}`;
const load = (site) => { try { return { ...EMPTY_DETAILS, ...JSON.parse(localStorage.getItem(keyFor(site)) || '{}') }; } catch { return EMPTY_DETAILS; } };

/** Details for one site, remembered on this computer so one client's never end up on another's. */
export function useSiteDetails(site) {
  const [state, setState] = useState({ site: '', details: EMPTY_DETAILS });
  useEffect(() => { if (site) setState({ site, details: load(site) }); }, [site]);
  const set = (patch) => setState((s) => {
    const details = { ...s.details, ...patch };
    try { localStorage.setItem(keyFor(s.site), JSON.stringify(details)); } catch { /* still works for this visit */ }
    return { ...s, details };
  });
  return [state.details, set];
}

export default function SiteDetails({ details: d, set, results }) {
  const errors = detailsErrors(d);
  const used = cleanDetails(d);
  const on = (k) => (e) => set({ [k]: e.target.value });
  const posts = results.filter((r) => ['blog_post', 'case_study', 'recipe'].includes(r.pageType));
  const noAuthor = posts.filter((r) => !r.author).length;
  const pages = results.filter((r) => r.status !== 'error').length;
  const url = (k, label, placeholder) => (
    <Field label={label} hint={errors[k] && <span className="font-semibold text-bad">{errors[k]}</span>}>
      <Input value={d[k]} onChange={on(k)} placeholder={placeholder} inputMode="url" aria-label={label} aria-invalid={!!errors[k]} />
    </Field>
  );
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">Author &amp; organization</h2>
          <p className="mt-0.5 text-[13.5px] text-mute">Fill in once. We add it to the code of every page.</p>
        </div>
        {(d.authorName || d.authorUrl || d.orgName || d.orgUrl || d.orgLogo) && <Button size="sm" variant="ghost" onClick={() => set(EMPTY_DETAILS)}>Clear</Button>}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="grid content-start gap-4 rounded-xl border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-[15px] font-bold"><UserRound className="size-4" /> Author</h3>
            <Segmented size="sm" value={d.authorType} onChange={(authorType) => set({ authorType })} items={[['Person', 'Person'], ['Organization', 'Company']]} />
          </div>
          <Field label="Author name"><Input value={d.authorName} onChange={on('authorName')} placeholder={d.authorType === 'Person' ? 'Asha Rao' : 'Acme Editorial Team'} aria-label="Author name" /></Field>
          {url('authorUrl', 'Author page URL', 'https://example.com/authors/asha-rao')}
          <Checkbox checked={d.keepAuthors} onChange={(keepAuthors) => set({ keepAuthors })} label="Keep the author where a page already has one" />
        </section>
        <section className="grid content-start gap-4 rounded-xl border border-line p-4">
          <h3 className="flex min-h-10 items-center gap-2 text-[15px] font-bold"><Building2 className="size-4" /> Organization</h3>
          <Field label="Organization name"><Input value={d.orgName} onChange={on('orgName')} placeholder="Acme Insurance Ltd" aria-label="Organization name" /></Field>
          {url('orgUrl', 'Organization URL', 'https://example.com')}
          {url('orgLogo', 'Logo URL', 'https://example.com/logo.png')}
        </section>
      </div>
      <div className="mt-4 grid gap-1.5 text-[13px]" aria-live="polite">
        {used.author && <Line>Author <b>{used.author.name}</b> goes on {d.keepAuthors ? `${noAuthor} of ${posts.length}` : `all ${posts.length}`} blog posts and articles.</Line>}
        {used.org && <Line>Organization {used.org.name ? <b>{used.org.name}</b> : 'details'} go{used.org.name ? 'es' : ''} on all {pages} pages.</Line>}
        {!used.author && posts.length > 0 && <p className="text-mute">{noAuthor ? <><Tag tone="warn">{noAuthor}</Tag> of {posts.length} posts have no author we could find.</> : `We found an author on all ${posts.length} posts. Anything you type here replaces it.`}</p>}
      </div>
    </Card>
  );
}
const Line = ({ children }) => <p className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ok" /><span>{children}</span></p>;
