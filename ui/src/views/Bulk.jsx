import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { Globe, Search, Square, Copy, ExternalLink, Check, Flag, FileSpreadsheet, FileArchive, Braces, FileText } from 'lucide-react';
import { Card, HeroCard, ArrowCycle, UnderlineTabs, Button, Input, Textarea, Select, Segmented, Dropzone, Ticker, Tag, Tip, Dialog, Code, ErrorNote, Field, Disclosure, cn } from '../components/ui.jsx';
import { api, ext, download, copyText } from '../lib/api.js';
import { buildReport } from '../lib/report.js';
import BeforeAfter, { BeforeAfterTable } from '../components/BeforeAfter.jsx';
import { zip, xlsxText } from '../lib/xlsx.js';

const STATUS = { none: ['No schema', 'bad'], partial: ['Partial', 'warn'], complete: ['Complete', 'ok'], error: ['Failed', 'mute'] };
const FLAG_LABEL = { 'low-confidence': 'page type is a guess', duplicate: 'same type added twice', mismatch: 'values not on the page', canonical: 'canonical points elsewhere', 'js-partial': 'JavaScript schema, may be incomplete', 'js-unchecked': 'JavaScript not checked' };
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PAGE = 100;
const pl = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ease = [0.22, 1, 0.36, 1];

function csvCell(v) {
  const s = v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function Bulk({ meta }) {
  const [mode, setMode] = useState('domain');
  const [domain, setDomain] = useState('');
  const [pasted, setPasted] = useState('');
  const [sheet, setSheet] = useState('');
  const [file, setFile] = useState(null); // { name, note, urls }
  const [fileErr, setFileErr] = useState('');
  const [maxUrls, setMaxUrls] = useState('250');
  const [formErr, setFormErr] = useState('');
  const [job, setJob] = useState(null); // { id, phase, message, total, done, discovery, error }
  const [results, setResults] = useState([]);
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ q: '', status: '', type: '', missing: '' });
  const [gen, setGen] = useState(null); // { urls, items | null, error }
  const tableRef = useRef(null);

  // Settings (extension) decide the default page cap.
  useEffect(() => { ext()?.getSettings().then((s) => setMaxUrls(String(s.maxUrls))); }, []);
  // Resume a scan from the URL (#job=…).
  useEffect(() => { const m = /job=([\w-]+)/.exec(location.hash); if (m) start(m[1]); }, []);

  async function readFile(f) {
    setFile(null); setFileErr('');
    try {
      if (/\.xls$/i.test(f.name)) throw new Error('Old .xls isn\'t supported. Save as .xlsx or .csv.');
      const text = /\.xlsx$/i.test(f.name) ? await xlsxText(await f.arrayBuffer()) : await f.text();
      const urls = [...new Set(text.match(/https?:\/\/[^\s,;"'<>|]+/gi) || [])];
      if (!urls.length) throw new Error(`No URLs found in ${f.name}`);
      setFile({ name: f.name, urls, note: `${urls.length.toLocaleString()} URLs ready` });
    } catch (e) { setFileErr(e.message); }
  }

  async function submit(e) {
    e.preventDefault();
    setFormErr('');
    let body;
    if (mode === 'domain') {
      if (!domain.trim()) return setFormErr('Enter a domain to scan.');
      body = { mode: 'domain', domain: domain.trim(), maxUrls: Number(maxUrls) };
    } else if (file || pasted.trim()) body = { mode: 'urls', urls: [...(file?.urls || []), pasted].join('\n'), maxUrls: Number(maxUrls) };
    else if (sheet.trim()) body = { mode: 'sheet', sheetUrl: sheet.trim(), maxUrls: Number(maxUrls) };
    else return setFormErr('Add a file, paste URLs or a Google Sheet link.');
    try { const { id } = await api('/api/jobs', body); start(id); } catch (ex) { setFormErr(ex.message); }
  }

  const poller = useRef(null);
  function start(id) {
    clearTimeout(poller.current);
    setResults([]); setSummary(null); setFilters({ q: '', status: '', type: '', missing: '' });
    setJob({ id, phase: 'queued' });
    history.replaceState(null, '', `#job=${id}`);
    let have = 0;
    const tick = async () => {
      let snap;
      try { snap = await api(`/api/jobs/${id}?since=${have}`, null, 'GET'); } catch (e) { setJob((j) => ({ ...j, phase: 'failed', error: e.message })); return; }
      have += snap.results.length;
      if (snap.results.length) setResults((r) => [...r, ...snap.results]);
      setSummary(snap.summary);
      setJob(snap);
      if (!['done', 'failed', 'cancelled'].includes(snap.phase)) poller.current = setTimeout(tick, snap.phase === 'scanning' ? 900 : 600);
    };
    tick();
  }
  useEffect(() => () => clearTimeout(poller.current), []);
  const running = job && !['done', 'failed', 'cancelled'].includes(job.phase);

  async function changeType(url, pageType) {
    try {
      const { result } = await api(`/api/jobs/${job.id}/type`, { url, pageType });
      setResults((rs) => rs.map((r) => (r.url === url ? result : r)));
      const snap = await api(`/api/jobs/${job.id}?since=999999`, null, 'GET');
      setSummary(snap.summary);
      toast.success(`Changed to ${result.pageTypeLabel}`);
    } catch (e) { toast.error(e.message); }
  }

  async function generate(urls, tab = 'code') {
    setGen({ urls, tab, items: null });
    try { const { items } = await api(`/api/jobs/${job.id}/generate`, { urls }); setGen((g) => (g?.urls === urls ? { ...g, items } : g)); }
    catch (e) { setGen((g) => (g?.urls === urls ? { ...g, items: [], error: e.message } : g)); }
  }

  const applyFilter = (f) => {
    setFilters({ q: '', status: '', type: '', missing: '', ...f });
    setTimeout(() => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const step = gen ? 4 : results.length && !running ? 3 : job ? 2 : 1;

  return (
    <div className="grid gap-5">
      <Stepper step={step} />

      <HeroCard>
        <h1 className="text-[28px] font-bold">Audit a website</h1>
        <p className="mt-1 text-mute">Add a site. We'll find what's missing.</p>
        <form id="scan-form" onSubmit={submit} className="mt-5 grid gap-4">
          <Segmented value={mode} onChange={setMode} items={[['domain', 'Website'], ['list', 'URL list']]} className="justify-self-start" />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={mode} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.2, ease }}>
              {mode === 'domain' ? (
                <Field label="Domain" hint="We'll find the pages for you.">
                  <Input icon={Globe} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="example.com" inputMode="url" aria-label="Domain" />
                </Field>
              ) : (
                <div className="grid gap-4">
                  <Dropzone onFile={readFile} file={file} error={fileErr} />
                  <div className="flex items-center gap-3 text-[12px] font-semibold uppercase tracking-wider text-faint"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field label="Paste URLs"><Textarea rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder={'https://example.com/\nhttps://example.com/blog/post'} aria-label="URLs, one per line" /></Field>
                    <Field label="Google Sheet link" hint="Shared as “Anyone with the link”."><Input icon={FileSpreadsheet} value={sheet} onChange={(e) => setSheet(e.target.value)} placeholder="docs.google.com/spreadsheets/…" aria-label="Google Sheet link" /></Field>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </form>
        {/* Outside the <form>: Radix Select won't open inside this form; the button submits it via form=. */}
        <div className="mt-4 flex flex-wrap items-center gap-3 pt-1">
          <span className="text-[13px] text-mute">Check up to</span>
          <Select value={maxUrls} onChange={setMaxUrls} options={['50', '100', '250', '500', '1000', '2500', '5000']} className="w-24" aria-label="Max pages" searchable={false} />
            <span className="text-[13px] text-mute">pages</span>
            <Button variant="primary" size="lg" type="submit" form="scan-form" disabled={running}>Start scan <ArrowCycle /></Button>
            {running && <Button type="button" onClick={() => api(`/api/jobs/${job.id}/cancel`, {}).catch(() => {})}><Square className="size-3.5" /> Stop</Button>}
        </div>
        <ErrorNote>{formErr}</ErrorNote>
      </HeroCard>

      {job && <Progress job={job} />}

      {summary && results.length > 0 && (
        <>
          <Overview summary={summary} onFilter={applyFilter} />
          <Plan results={results} meta={meta} onView={applyFilter} onGenerate={generate} />
          <div className="grid gap-5 lg:grid-cols-2">
            <SchemaTable summary={summary} onFilter={applyFilter} />
            <TypeTable summary={summary} onFilter={applyFilter} />
          </div>
          <div ref={tableRef} className="scroll-mt-6">
            <Pages results={results} meta={meta} filters={filters} setFilters={setFilters} summary={summary} onType={changeType} onGenerate={generate}
              onExport={() => download(stamp(results, 'audit', 'xlsx'), buildReport({ results, site: site(results) }), XLSX)} />
          </div>
        </>
      )}

      <GenerateDialog gen={gen} results={results} onClose={() => setGen(null)} />
    </div>
  );
}

const site = (rs) => { try { return new URL(rs[0]?.url).hostname.replace(/^www\./, ''); } catch { return 'site'; } };
const stamp = (rs, kind, ext) => `schema-${kind}-${site(rs).replace(/[^\w.-]+/g, '_')}-${new Date().toISOString().slice(0, 10)}.${ext}`;

// ------------------------------------------------------------ stepper
function Stepper({ step }) {
  const steps = ['Add URLs', 'Scan', 'Review', 'Download'];
  return (
    <ol className="flex flex-wrap gap-2" aria-label="Progress">
      {steps.map((s, i) => {
        const n = i + 1; const on = n === step; const done = n < step;
        return (
          <li key={s} className={cn('relative flex items-center gap-2 rounded-lg border px-3 h-9 text-[13px] font-semibold transition-colors duration-300',
            on ? 'border-transparent bg-icy text-ink' : done ? 'border-transparent bg-green text-ink' : 'border-line bg-card text-faint')}>
            <span className="grid size-5 place-items-center rounded-md bg-card/70 text-[11.5px] font-bold tabular-nums">{done ? <Check className="size-3" strokeWidth={3} /> : n}</span>{s}
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------ progress
function Progress({ job }) {
  const labels = { queued: 'Getting ready', discovering: 'Finding pages', scanning: 'Checking pages', done: 'Done', failed: 'Scan failed', cancelled: 'Stopped' };
  const d = job.discovery;
  let note = '';
  if (d) {
    if (d.source === 'sitemap') note = `${d.totalFound?.toLocaleString()} pages in the sitemap${d.truncated ? `, checking ${d.scanned?.toLocaleString()}` : ''}`;
    else if (d.source === 'crawl') note = `No sitemap. Found ${d.totalFound} pages by following links.`;
    else note = `${d.totalFound?.toLocaleString()} URLs${d.truncated ? `, checking the first ${d.scanned}` : ''}`;
  }
  const pct = job.total ? job.done / job.total : 0;
  const indeterminate = ['queued', 'discovering'].includes(job.phase);
  const live = !['done', 'failed', 'cancelled'].includes(job.phase);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
      <Card className="py-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <strong className="font-display text-[17px]">{labels[job.phase] || job.phase}</strong>
          <span className="text-[13px] text-mute tabular-nums">{job.error || (job.total ? `${job.done} / ${job.total}` : job.message)}</span>
        </div>
        <div className="relative h-2.5 overflow-hidden rounded-full bg-wash-2">
          {indeterminate ? <div className="absolute inset-y-0 w-1/3 rounded-full bg-sky animate-[shimmer_1.3s_ease-in-out_infinite]" />
            : <motion.div className="h-full origin-left rounded-full bg-sky" initial={false} animate={{ scaleX: pct || (live ? 0.02 : 1) }} transition={{ duration: 0.5, ease }} />}
        </div>
        {note && <p className="mt-2.5 text-[12.5px] text-mute">{note}</p>}
      </Card>
    </motion.div>
  );
}

// ------------------------------------------------------------ overview
function Overview({ summary: s, onFilter }) {
  const ok = s.scanned - s.errors;
  const score = ok ? Math.max(0, Math.round(((s.complete + s.partial * 0.5) / ok) * 100 - (s.invalid / ok) * 10)) : 0;
  const tone = score >= 80 ? 'bg-green' : score >= 50 ? 'bg-petal' : 'bg-pink';
  const verdict = score >= 80 ? 'In good shape' : score >= 50 ? 'Room to improve' : 'Lots of quick wins';
  const tiles = [
    { n: s.withoutSchema, l: 'No schema', h: 'Nothing on the page', f: { status: 'none' }, bg: 'bg-pink' },
    { n: s.partial, l: 'Partly done', h: 'Missing required types', f: { status: 'partial' }, bg: 'bg-petal' },
    { n: s.complete, l: 'All set', h: 'Nothing required missing', f: { status: 'complete' }, bg: 'bg-green' },
    { n: s.invalid, l: 'Has errors', h: 'Broken existing markup', f: { status: 'invalid' }, bg: 'bg-pink' },
    { n: s.review || 0, l: 'Needs review', h: 'Worth a human look', f: { status: 'review' }, bg: 'bg-icy' },
    { n: s.errors, l: 'Failed to load', h: 'Blocked or not HTML', f: { status: 'error' }, bg: 'bg-wash' },
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[300px_1fr]">
      <Card className="grid content-start gap-3">
        <div className="text-[13px] font-semibold text-mute">Schema health</div>
        <div className="font-display text-[64px] font-bold leading-none tracking-tighter"><Ticker value={score} /><span className="text-xl text-faint"> /100</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-wash-2"><motion.div className={cn('h-full origin-left rounded-full', tone)} initial={{ scaleX: 0 }} animate={{ scaleX: score / 100 }} transition={{ duration: 1, ease }} /></div>
        <span className={cn('justify-self-start rounded-md px-2 py-0.5 text-[13px] font-bold', tone)}>{verdict}</span>
        <p className="text-[13px] text-mute">{pl(s.scanned, 'page')} checked.</p>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t, i) => (
          <motion.button key={t.l} type="button" onClick={() => onFilter(t.f)} title={t.h}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04, duration: 0.4, ease }} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }}
            className={cn('grid content-start rounded-2xl border p-4 text-left transition-colors', t.n ? cn(t.bg, 'border-transparent') : 'border-line bg-card hover:border-ink')}>
            <span className="text-[13px] font-semibold">{t.l}</span>
            <Ticker value={t.n} className="my-1 font-display text-[32px] font-bold leading-none tracking-tight" />
            <span className="text-[12px] text-ink/65">{t.h}</span>
          </motion.button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------ to-do list
function Plan({ results: rs, meta, onView, onGenerate }) {
  const ok = rs.filter((r) => r.status !== 'error');
  const count = (st) => rs.filter((r) => r.status === st).length;
  const seg = [['complete', 'All set', 'bg-[#5fd47e]'], ['partial', 'Partial', 'bg-petal'], ['none', 'No schema', 'bg-[#ff8fb6]'], ['error', 'Failed', 'bg-wash-2']];
  const group = (list, key) => { const m = new Map(); for (const r of list) for (const k of [].concat(key(r))) { if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m].sort((a, b) => b[1].length - a[1].length); };

  const none = ok.filter((r) => r.status === 'none');
  const partial = ok.filter((r) => r.status === 'partial');
  const invalid = ok.filter((r) => r.errorCount);
  const review = ok.filter((r) => r.review?.length);
  const failed = rs.filter((r) => r.status === 'error');
  const flags = new Map(); review.forEach((r) => r.review.forEach((f) => flags.set(f.code, (flags.get(f.code) || 0) + 1)));
  const errs = new Map(); invalid.forEach((r) => (r.issues || []).filter((i) => i.severity === 'error').forEach((i) => { const k = i.message.replace(/^[^:]*:\s*/, ''); errs.set(k, (errs.get(k) || 0) + 1); }));

  const sections = [
    none.length && { title: `Add schema to ${pl(none.length, 'page')}`, rows: group(none, (r) => r.pageType).map(([pt, l]) => ({ title: <><b>{l.length}</b> × {l[0].pageTypeLabel}</>, chips: l[0].required, urls: l.map((r) => r.url), filter: { status: 'none', type: pt }, gen: true })) },
    partial.length && { title: `Finish ${pl(partial.length, 'partial page')}`, rows: group(partial, (r) => r.missing).map(([t, l]) => ({ title: <><b>{l.length}</b> {l.length === 1 ? 'page' : 'pages'} missing</>, chips: [t], sub: meta?.schemaNotes?.[t], urls: l.map((r) => r.url), filter: { missing: t }, gen: true })) },
    invalid.length && { title: 'Fix broken markup', rows: [{ title: <><b>{invalid.length}</b> {invalid.length === 1 ? 'page has' : 'pages have'} errors</>, sub: [...errs].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([m, c]) => `${m} ×${c}`).join(' · '), urls: invalid.map((r) => r.url), filter: { status: 'invalid' }, gen: true }] },
    review.length && { title: 'Double-check', rows: [{ title: <><b>{review.length}</b> {review.length === 1 ? 'page needs' : 'pages need'} a look</>, sub: [...flags].map(([k, c]) => `${FLAG_LABEL[k] || k} ×${c}`).join(' · '), urls: review.map((r) => r.url), filter: { status: 'review' } }] },
    failed.length && { title: "Couldn't check", rows: [{ title: <><b>{failed.length}</b> {failed.length === 1 ? 'URL' : 'URLs'} failed</>, sub: [...new Set(failed.map((r) => r.error))].slice(0, 2).join(' · '), urls: failed.map((r) => r.url), filter: { status: 'error' } }] },
  ].filter(Boolean);

  return (
    <Card>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl font-bold">Coverage</h2><span className="text-[13px] text-mute">{pl(ok.length, 'page')}</span></div>
      <div className="mt-3 flex h-3 gap-[3px] overflow-hidden rounded-full bg-wash">
        {seg.map(([k, l, c]) => count(k) > 0 && <motion.span key={k} className={cn('rounded-full', c)} initial={{ flexGrow: 0 }} animate={{ flexGrow: count(k) }} transition={{ duration: 0.8, ease }} title={`${l}: ${count(k)}`} />)}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {seg.map(([k, l, c]) => (
          <button key={k} type="button" onClick={() => onView({ status: k })} className="flex items-center gap-2 text-[13px] hover:underline">
            <span className={cn('h-3 w-3 rounded-[3px]', c)} />{l} <b>{count(k)}</b>
          </button>
        ))}
      </div>

      <h2 className="mt-8 text-xl font-bold">To-do <span className="text-[13px] font-normal text-mute">biggest wins first</span></h2>
      {!sections.length && <p className="mt-3 rounded-xl bg-green px-4 py-3 font-semibold">Every page has what it needs. Nice.</p>}
      <div className="mt-3 grid gap-5">
        {sections.map((sec, si) => (
          <div key={si}>
            <div className="mb-1.5 flex items-center gap-2 font-semibold"><span className="font-mono text-[11.5px] text-faint">0{si + 1}</span>{sec.title}</div>
            <div className="divide-y divide-line border-y border-line">
              {sec.rows.map((r, i) => (
                <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.03 }}
                  className="flex flex-col gap-3 py-3 transition-colors hover:bg-wash/60 sm:flex-row sm:items-center sm:justify-between sm:px-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">{r.title} {r.chips?.map((c) => <Tag key={c} tone="info">{c}</Tag>)}</div>
                    {r.sub && <div className="mt-0.5 text-[12.5px] text-mute">{r.sub}</div>}
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button size="sm" onClick={() => onView(r.filter)}>See {r.urls.length}</Button>
                    {r.gen && <Button size="sm" variant="primary" onClick={() => onGenerate(r.urls)}>Get code</Button>}
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ small tables
function SchemaTable({ summary, onFilter }) {
  const rows = Object.entries(summary.bySchema).filter(([, v]) => v.needed > 0).sort((a, b) => b[1].missing - a[1].missing || b[1].needed - a[1].needed);
  return (
    <Card>
      <h2 className="text-lg font-bold">Schema needed</h2>
      <div className="mt-3 divide-y divide-line">
        {rows.map(([t, v]) => (
          <button key={t} type="button" onClick={() => onFilter({ missing: t })} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 py-2.5 text-left transition-colors hover:bg-wash/60 sm:px-2">
            <div>
              <div className="font-semibold">{t}</div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-wash-2"><motion.div className="h-full origin-left rounded-full bg-[#5fd47e]" initial={{ scaleX: 0 }} animate={{ scaleX: v.present / v.needed }} transition={{ duration: 0.8, ease }} /></div>
            </div>
            <div className="text-right text-[13px] tabular-nums"><b>{v.present}</b><span className="text-mute">/{v.needed}</span>{v.missing > 0 && <Tag tone="bad" className="ml-2">{v.missing} missing</Tag>}</div>
          </button>
        ))}
      </div>
    </Card>
  );
}
function TypeTable({ summary, onFilter }) {
  const rows = Object.entries(summary.byPageType).sort((a, b) => b[1].count - a[1].count);
  return (
    <Card>
      <h2 className="text-lg font-bold">Page types</h2>
      <div className="mt-3 divide-y divide-line">
        {rows.map(([k, v]) => (
          <button key={k} type="button" onClick={() => onFilter({ type: k })} className="grid w-full grid-cols-[1fr_auto] items-center gap-3 py-2.5 text-left transition-colors hover:bg-wash/60 sm:px-2">
            <div className="min-w-0"><div className="font-semibold">{v.label}</div><div className="mt-1 flex flex-wrap gap-1">{v.required.map((t) => <Tag key={t} tone="line">{t}</Tag>)}</div></div>
            <div className="text-right text-[13px] tabular-nums"><b>{v.count}</b>{v.needsWork > 0 && <Tag tone="warn" className="ml-2">{v.needsWork} to fix</Tag>}</div>
          </button>
        ))}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------ all pages
function Pages({ results, meta, filters, setFilters, summary, onType, onGenerate, onExport }) {
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [filters]);
  const { q, status, type, missing } = filters;
  const rows = useMemo(() => results.filter((r) => {
    if (q && !`${r.url} ${r.title || ''}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (status === 'invalid') { if (!r.errorCount) return false; } else if (status === 'review') { if (!r.review?.length) return false; } else if (status && r.status !== status) return false;
    if (type && r.pageType !== type) return false;
    if (missing && !(r.missing || []).includes(missing)) return false;
    return true;
  }), [results, filters]);
  const typeOpts = Object.entries(meta?.pageTypes || {}).map(([value, v]) => ({ value, label: v.label }));
  const set = (k) => (val) => setFilters((f) => ({ ...f, [k]: val }));
  const okRows = rows.filter((r) => r.status !== 'error');

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">All pages <span className="text-[14px] font-normal text-mute tabular-nums">{rows.length}{rows.length !== results.length ? ` of ${results.length}` : ''}</span></h2>
        <div className="flex flex-wrap gap-2">
          <Button onClick={onExport}><FileSpreadsheet className="size-4" /> Excel report</Button>
          <Button variant="primary" disabled={!okRows.length} onClick={() => onGenerate(okRows.map((r) => r.url))}>Get code for {okRows.length}</Button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <div className="min-w-52 flex-1"><Input icon={Search} type="search" value={q} onChange={(e) => set('q')(e.target.value)} placeholder="Search pages" aria-label="Search pages" /></div>
        <Select className="w-44" value={status} onChange={set('status')} aria-label="Status" searchable={false}
          options={[{ value: '', label: 'Any status' }, { value: 'none', label: 'No schema' }, { value: 'partial', label: 'Partial' }, { value: 'complete', label: 'Complete' }, { value: 'invalid', label: 'Has errors' }, { value: 'review', label: 'Needs review' }, { value: 'error', label: 'Failed' }]} />
        <Select className="w-48" value={type} onChange={set('type')} aria-label="Page type"
          options={[{ value: '', label: 'Any page type' }, ...Object.entries(summary.byPageType).map(([k, v]) => ({ value: k, label: `${v.label} (${v.count})` }))]} />
        <Select className="w-48" value={missing} onChange={set('missing')} aria-label="Missing schema"
          options={[{ value: '', label: 'Any schema' }, ...Object.entries(summary.bySchema).filter(([, v]) => v.missing).map(([t, v]) => ({ value: t, label: `Missing ${t} (${v.missing})` }))]} />
        {(q || status || type || missing) && <Button variant="ghost" onClick={() => setFilters({ q: '', status: '', type: '', missing: '' })}>Clear</Button>}
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-line">
        <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_90px_96px] gap-3 bg-wash px-4 py-2.5 text-[11.5px] font-bold uppercase tracking-wider text-mute lg:grid">
          <span>Page</span><span>Type</span><span>Has</span><span>Missing</span><span>Status</span><span />
        </div>
        <div className="divide-y divide-line">
          {rows.slice(0, limit).map((r) => <PageRow key={r.url} r={r} typeOpts={typeOpts} onType={onType} onGenerate={onGenerate} />)}
          {!rows.length && <p className="px-4 py-10 text-center text-mute">No pages match.</p>}
        </div>
      </div>
      {rows.length > limit && <div className="mt-4 text-center"><Button onClick={() => setLimit((l) => l + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more</Button></div>}
    </Card>
  );
}

function PageRow({ r, typeOpts, onType, onGenerate }) {
  const [label, tone] = STATUS[r.status];
  const path = r.url.replace(/^https?:\/\/(www\.)?/, '');
  if (r.status === 'error') {
    return (
      <div className="grid gap-1 px-4 py-3 lg:grid-cols-[minmax(0,2.2fr)_1fr_90px_84px] lg:items-center lg:gap-3">
        <a href={r.url} target="_blank" rel="noopener noreferrer" className="truncate font-semibold hover:text-link">{path}</a>
        <span className="text-[13px] text-mute">{r.error}</span><Tag tone="mute">Failed</Tag><span />
      </div>
    );
  }
  const errs = (r.issues || []).filter((i) => i.severity === 'error');
  return (
    <div className="grid gap-2 px-4 py-3 text-[13px] transition-colors hover:bg-wash/50 lg:grid-cols-[minmax(0,2.2fr)_minmax(0,1.3fr)_minmax(0,1.4fr)_minmax(0,1.2fr)_90px_96px] lg:items-start lg:gap-3">
      <div className="min-w-0">
        <a href={r.finalUrl || r.url} target="_blank" rel="noopener noreferrer" className="group inline-flex max-w-full items-center gap-1 font-semibold hover:text-link">
          <span className="truncate">{path}</span><ExternalLink className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60" />
        </a>
        {r.title && <div className="truncate text-[12px] text-mute">{r.title}</div>}
        {r.review?.length > 0 && (
          <Tip content={r.review.map((f) => f.message).join('\n')}>
            <span className="mt-1.5 inline-flex max-w-full cursor-help items-center gap-1 rounded-md bg-icy px-1.5 py-0.5 text-[11.5px] font-semibold"><Flag className="size-3" /> <span className="truncate">{FLAG_LABEL[r.review[0].code] || 'Needs review'}{r.review.length > 1 ? ` +${r.review.length - 1}` : ''}</span></span>
          </Tip>
        )}
      </div>
      <div>
        <Select size="sm" value={r.pageType} onChange={(v) => onType(r.url, v)} options={typeOpts} aria-label="Page type" className="max-w-full" />
        <Tip content={(r.reasons || []).join('\n')}>
          <span className={cn('mt-1 block w-fit cursor-help text-[11.5px]', r.confidence === 'low' && !r.overridden ? 'font-semibold text-bad' : 'text-mute')}>{r.overridden ? 'set by you' : `${r.confidence} confidence`}</span>
        </Tip>
      </div>
      <div className="flex flex-wrap gap-1">
        {(r.topTypes?.length ? r.topTypes : r.existingTypes).slice(0, 6).map((t) => <Tag key={t} tone="line">{t}</Tag>)}
        {!r.existingTypes.length && <span className="text-mute">None</span>}
        {errs.length > 0 && <Tip content={errs.map((e) => e.message).join('\n')}><span className="w-full cursor-help text-[11.5px] font-semibold text-bad">{errs.length} error{errs.length > 1 ? 's' : ''}</span></Tip>}
      </div>
      <div className="flex flex-wrap gap-1">
        {r.missing.map((t) => <Tag key={t} tone="bad">{t}</Tag>)}
        {r.missingRecommended.map((t) => <Tip key={t} content="Recommended"><span><Tag tone="line" className="border-dashed text-mute">{t}</Tag></span></Tip>)}
        {!r.missing.length && !r.missingRecommended.length && <span className="text-mute">Nothing</span>}
      </div>
      <div><Tag tone={tone}>{label}</Tag></div>
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={() => onGenerate([r.url])}>Get code</Button>
        <Button size="sm" variant="ghost" onClick={() => onGenerate([r.url], 'compare')}>Compare</Button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ generated code dialog
function GenerateDialog({ gen, results, onClose }) {
  const items = gen?.items;
  const ok = (items || []).filter((i) => !i.error);
  const single = gen?.urls.length === 1;
  const checks = (it) => [
    ...(it.mismatches || []).map((m) => `${m.type} ${m.prop} “${m.value}” isn't on the page.`),
    ...(it.duplicates || []).map((d) => `${d.type} appears ${d.count} times.`),
  ];
  const title = !items ? 'Generating…' : single ? `${ok[0]?.pageTypeLabel || 'Page'}: code` : `Code for ${pl(ok.length, 'page')}`;

  const files = {
    xlsx: () => download(stamp(results, 'report', 'xlsx'), buildReport({ results: results.filter((r) => gen.urls.includes(r.url)), site: site(results), generated: ok }), XLSX),
    zip: () => {
      const used = new Set();
      const slug = (u) => { const b = u.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '').replace(/[^\w.-]+/g, '_').slice(0, 120) || 'page'; let k = b; for (let n = 2; used.has(k); n++) k = `${b}-${n}`; used.add(k); return k; };
      const out = []; const index = [['File', 'URL', 'Page type', 'Schema types', 'Fields to fill in', 'Needs review']];
      for (const i of ok) {
        const name = slug(i.url);
        out.push({ name: `json/${name}.json`, data: JSON.stringify(i.jsonld, null, 2) }, { name: `html/${name}.html`, data: i.script });
        index.push([name, i.url, i.pageTypeLabel, i.types, i.todos.join(' | ') || 'none', checks(i).join(' | ')]);
      }
      out.push({ name: 'index.csv', data: '﻿' + index.map((r) => r.map(csvCell).join(',')).join('\r\n') });
      out.push({ name: 'README.txt', data: `Schema Studio export for ${site(results)}\n\njson/  JSON-LD per page\nhtml/  the same code in a <script> tag, ready for the page <head>\nindex.csv  which file is which URL, and what to fill in\n\nReplace every "TODO: ..." value, then test at https://search.google.com/test/rich-results\n` });
      download(stamp(results, 'bulk', 'zip'), zip(out), 'application/zip');
    },
    json: () => download(stamp(results, 'bulk', 'json'), JSON.stringify(ok.map(({ url, pageType, types, todos, mismatches, duplicates, jsonld }) => ({ url, pageType, types, todos, needsReview: [...(mismatches || []), ...(duplicates || [])], jsonld })), null, 2), 'application/json'),
    csv: () => {
      const rows = [['URL', 'Page type', 'Schema types', 'Fields to fill in', 'Script']];
      ok.forEach((i) => rows.push([i.url, i.pageTypeLabel, i.types, i.todos.join(' | ') || 'none', `<script type="application/ld+json">${JSON.stringify(i.jsonld)}</script>`]));
      download(stamp(results, 'bulk', 'csv'), '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), 'text/csv');
    },
  };

  return (
    <Dialog open={!!gen} onOpenChange={(o) => !o && onClose()} title={title} subtitle={single ? gen?.urls[0] : ''} wide={single}>
      {!items && <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-xl bg-wash" />)}</div>}
      {gen?.error && <ErrorNote>{gen.error}</ErrorNote>}
      {items && single && ok[0] && <SingleCode key={gen.urls[0]} it={ok[0]} checks={checks(ok[0])} startTab={gen.tab} />}
      {items && !single && (
        <div className="grid gap-4">
          <div className="flex flex-wrap gap-2">
            {Object.entries(ok.reduce((m, i) => ({ ...m, [i.pageTypeLabel]: (m[i.pageTypeLabel] || 0) + 1 }), {})).map(([k, n]) => <Tag key={k} tone="line" className="text-[12.5px]">{k} · {n}</Tag>)}
          </div>
          <div>
            <div className="mb-2 text-[13px] font-semibold">Before vs after</div>
            <BeforeAfterTable items={ok} />
          </div>
          {ok.some((i) => checks(i).length) && <p className="rounded-xl bg-icy/60 px-4 py-3 text-[13.5px]"><b>{pl(ok.filter((i) => checks(i).length).length, 'page')} to double-check.</b> Listed in the Excel report.</p>}
          {ok.some((i) => i.todos.length) && <p className="rounded-xl bg-petal/60 px-4 py-3 text-[13.5px]"><b>{ok.reduce((n, i) => n + i.todos.length, 0)} TODO fields</b> to fill in before publishing.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <DlCard icon={FileSpreadsheet} bg="bg-green" title="Excel report" text="Best for sharing" onClick={files.xlsx} />
            <DlCard icon={FileArchive} bg="bg-icy" title="ZIP of files" text="One file per page" onClick={files.zip} />
            <DlCard icon={Braces} bg="bg-petal" title="JSON" text="For scripts and APIs" onClick={files.json} />
            <DlCard icon={FileText} bg="bg-wash-2" title="CSV" text="For CMS import plugins" onClick={files.csv} />
          </div>
        </div>
      )}
    </Dialog>
  );
}

function DlCard({ icon: Icon, bg, title, text, onClick }) {
  return (
    <motion.button type="button" onClick={() => { onClick(); toast.success(`${title} downloaded`); }} whileHover={{ y: -2 }} whileTap={{ scale: 0.98 }}
      className="flex items-center gap-3.5 rounded-2xl border border-line bg-card p-4 text-left transition-colors hover:border-ink">
      <span className={cn('grid size-11 shrink-0 place-items-center rounded-xl', bg)}><Icon className="size-5" /></span>
      <span><span className="block font-semibold">{title}</span><span className="text-[12.5px] text-mute">{text}</span></span>
    </motion.button>
  );
}

function SingleCode({ it, checks, startTab = 'code' }) {
  const [tab, setTab] = useState(startTab);
  const json = JSON.stringify(it.jsonld, null, 2);
  const copy = async (t) => { await copyText(t); toast.success('Copied to clipboard'); };
  const counts = `${(it.newTypes || []).length} new type${(it.newTypes || []).length === 1 ? '' : 's'}`;
  return (
    <div className="grid gap-4">
      <UnderlineTabs value={tab} onChange={setTab} items={[['code', 'Code'], ['compare', <>Before vs after <Tag tone="new">{counts}</Tag></>]]} />
      {tab === 'compare' ? <BeforeAfter it={it} /> : <>
      <div className="flex flex-wrap gap-1">{it.types.map((t) => <Tag key={t} tone={it.newTypes.includes(t) ? 'new' : 'line'}>{t}{it.newTypes.includes(t) ? ' · new' : ''}</Tag>)}</div>
      {checks.length > 0 ? (
        <div className="rounded-xl bg-icy/60 px-4 py-3 text-[13.5px]"><b>Check before publishing</b><ul className="mt-1 list-disc pl-5">{checks.map((c) => <li key={c}>{c}</li>)}</ul></div>
      ) : <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ok"><Check className="size-4" /> Matches what's on the page.</p>}
      {it.todos.length > 0 && <div className="rounded-xl bg-petal/60 px-4 py-3 text-[13.5px]"><b>Fill in {it.todos.length} field{it.todos.length > 1 ? 's' : ''}</b><ul className="mt-1 list-disc pl-5">{it.todos.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      <Code text={`<script type="application/ld+json">\n${json}\n</script>`} className="max-h-[45vh]" />
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => copy(it.script)}><Copy className="size-4" /> Copy script tag</Button>
        <Button onClick={() => copy(json)}>Copy JSON</Button>
        <Button onClick={() => window.open('https://search.google.com/test/rich-results', '_blank', 'noopener')}><ExternalLink className="size-4" /> Google test</Button>
      </div>
      <Disclosure title="How do I add this?">
        <ol className="list-decimal space-y-1 px-9 py-3 text-[13.5px]">
          <li>Copy the script tag.</li>
          <li>Paste it in the page's <code>&lt;head&gt;</code> or your SEO plugin.</li>
          <li>Replace any TODO values.</li>
          <li>Run Google's test on the live page.</li>
        </ol>
      </Disclosure>
      </>}
    </div>
  );
}
