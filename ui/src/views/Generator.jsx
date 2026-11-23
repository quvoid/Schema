import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import { Globe, Crosshair, Plus, Trash2, Copy, ExternalLink, RotateCcw, ShieldCheck, ArrowRight } from 'lucide-react';
import { Card, HeroCard, ArrowCycle, Button, Input, Textarea, Select, UnderlineTabs, Tag, Field, Checkbox, ErrorNote, Code, Disclosure, Tip, cn } from '../components/ui.jsx';
import { ValidationReport, Counts } from '../components/Validation.jsx';
import { TYPES, DOCS, clean, flatFields, flatten, typeMatch, prettyPath, isSubset } from '../lib/forms.js';
import { api, ext, copyText } from '../lib/api.js';

const TYPE_OPTIONS = Object.entries(TYPES).map(([value, t]) => ({ value, label: t.label }));
const emptyValues = () => Object.fromEntries(Object.keys(TYPES).map((k) => [k, {}]));
const DATE_SRC = { datePublished: 'published', dateModified: 'modified', uploadDate: 'published', datePosted: 'published' };

function setPath(obj, path, val) {
  const parts = path.split('.');
  const root = structuredClone(obj);
  let o = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i];
    if (o[p] == null) o[p] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    o = o[p];
  }
  o[parts.at(-1)] = val;
  return root;
}
function localOffset() {
  const m = -new Date().getTimezoneOffset();
  return `${m >= 0 ? '+' : '-'}${String(Math.floor(Math.abs(m) / 60)).padStart(2, '0')}:${String(Math.abs(m) % 60).padStart(2, '0')}`;
}

export default function Generator({ panel, onValidate }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [type, setType] = useState('article');
  const [values, setValues] = useState(emptyValues);
  const [filled, setFilled] = useState({});
  const [data, setData] = useState(null);
  const [cmpIndex, setCmpIndex] = useState(-1);
  const [keepExtra, setKeepExtra] = useState(true);
  const [tag, setTag] = useState(true);
  const [tab, setTab] = useState('json');
  const [validation, setValidation] = useState(null);
  const [oldCounts, setOldCounts] = useState({});

  const t = TYPES[type];
  const v = values[type];
  // Default each select to its first option.
  useEffect(() => {
    const missing = flatFields(t.fields).filter((f) => f.type === 'select' && v[f.k] == null);
    if (missing.length) setValues((all) => ({ ...all, [type]: { ...all[type], ...Object.fromEntries(missing.map((f) => [f.k, f.opts[0]])) } }));
  }, [type, v]);

  const existing = data?.existing || [];
  const bare = useMemo(() => { const raw = t.build(v); return clean(raw) || { '@type': raw['@type'] }; }, [t, v]);
  const bareType = String(bare['@type']);
  // Pick the page's current item that best matches the type being built.
  useEffect(() => {
    let best = -1; let score = 0;
    existing.forEach((it, i) => { const s = typeMatch(it.type, bareType); if (s > score) { score = s; best = i; } });
    setCmpIndex(best);
  }, [bareType, data]);

  const json = useMemo(() => {
    const cur = existing[cmpIndex];
    if (keepExtra && cur && typeMatch(cur.type, bareType) >= 2) {
      const { '@context': _c, ...old } = cur.node;
      const merged = { ...old, ...bare };
      for (const [k, nv] of Object.entries(bare)) {
        const ov = old[k];
        if (Array.isArray(ov) && ov.length > 1 && !Array.isArray(nv) && ov.some((x) => isSubset(nv, x))) merged[k] = ov;
      }
      return { '@context': 'https://schema.org', ...merged };
    }
    return { '@context': 'https://schema.org', ...bare };
  }, [bare, cmpIndex, keepExtra, data]);
  const text = JSON.stringify(json, null, 2);
  const output = tag ? `<script type="application/ld+json">\n${text}\n</script>` : text;

  // Live validation (debounced).
  const seq = useRef(0);
  useEffect(() => {
    const id = setTimeout(async () => {
      const n = ++seq.current;
      try { const r = await api('/api/validate', { code: text }); if (n === seq.current) setValidation(r); } catch { /* shown on next change */ }
    }, 350);
    return () => clearTimeout(id);
  }, [text]);
  // Error counts for the page's current item, once per item.
  useEffect(() => {
    const cur = existing[cmpIndex];
    if (!cur || oldCounts[cmpIndex]) return;
    api('/api/validate', { code: JSON.stringify(cur.node) })
      .then((r) => setOldCounts((o) => ({ ...o, [cmpIndex]: { errors: r.errors, warnings: r.warnings } })))
      .catch(() => setOldCounts((o) => ({ ...o, [cmpIndex]: { errors: '?', warnings: '?' } })));
  }, [cmpIndex, data]);

  async function fetchPage(u = url.trim()) {
    if (!u) return;
    setBusy(true); setErr('');
    try {
      const d = await api('/api/analyze', { url: u });
      const vals = emptyValues(); const fl = {};
      for (const [k, x] of Object.entries(d.values)) {
        vals[k] = structuredClone(x);
        fl[k] = new Set(Object.entries(x).filter(([, y]) => (Array.isArray(y) ? y.length : y)).map(([f]) => f));
      }
      setValues(vals); setFilled(fl); setData(d); setOldCounts({}); setType(d.suggested);
      toast.success('Form filled from the page');
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }
  useEffect(() => {
    if (!panel || !ext()) return;
    ext().tabUrl().then((u) => { if (u) { setUrl(u); fetchPage(u); } });
  }, []);

  const set = (path, val) => {
    setValues((all) => ({ ...all, [type]: setPath(all[type], path, val) }));
    const top = path.split('.')[0];
    if (filled[type]?.has(top)) setFilled((f) => { const s = new Set(f[type]); s.delete(top); return { ...f, [type]: s }; });
  };
  const isFilled = (k) => !!filled[type]?.has(k) && !!v[k];

  const copy = async () => { await copyText(output); toast.success('Copied to clipboard'); };
  const google = async () => { try { await copyText(output); } catch { /* ignore */ } window.open('https://search.google.com/test/rich-results', '_blank', 'noopener'); toast('Code copied. Paste it under "Code" in Google\'s test.'); };
  const reset = () => { setValues((all) => ({ ...all, [type]: {} })); setFilled((f) => ({ ...f, [type]: new Set() })); };

  const [main, sub] = t.label.split(/\s*\((.*)\)\s*$/);
  const refs = DOCS[type] || { s: [], g: [] };
  const vBadge = validation ? (validation.errors ? <Tag tone="bad">{validation.errors}</Tag> : validation.warnings ? <Tag tone="warn">{validation.warnings}</Tag> : <Tag tone="ok">✓</Tag>) : null;

  return (
    <div className="grid gap-5">
      <HeroCard className={panel ? 'p-4' : ''}>
        <h1 className={panel ? 'text-xl font-bold' : 'text-[28px] font-bold'}>Make schema for a page</h1>
        <p className="mt-1 text-mute">Paste a URL. We fill the form; you check it and copy.</p>
        <form className="mt-5 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); fetchPage(); }}>
          <div className="min-w-56 flex-1"><Input icon={Globe} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/blog/my-post" inputMode="url" aria-label="Page URL" /></div>
          {ext() && <Button type="button" onClick={async () => { const u = await ext().tabUrl(); if (u) { setUrl(u); fetchPage(u); } }}><Crosshair className="size-4" /> This tab</Button>}
          <Button variant="primary" type="submit" loading={busy}>{busy ? 'Reading page…' : <>Fetch &amp; fill <ArrowCycle /></>}</Button>
        </form>
        <ErrorNote>{err}</ErrorNote>
        <AnimatePresence>
          {data && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="overflow-hidden">
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl bg-wash px-4 py-3 text-[13px]">
                <span>Page type <Tip content={data.reasons?.slice(0, 3).join('\n')}><b className="cursor-help underline decoration-dotted underline-offset-2">{data.pageTypeLabel}</b></Tip></span>
                <span>Existing schema <b>{data.existingTypes.length ? data.existingTypes.slice(0, 5).join(', ') : 'none'}</b></span>
                {data.existingTypes.length > 0 && <Counts errors={data.validation.errors} warnings={data.validation.warnings} />}
                {data.existingTypes.length > 0 && <button type="button" className="font-semibold text-link underline underline-offset-2" onClick={() => onValidate({ url: data.url })}>Full report</button>}
                <span className="flex items-center gap-1.5 text-mute"><span className="inline-block h-3 w-3 rounded-[3px] bg-green" /> filled from the page</span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </HeroCard>

      <div className={cn('grid items-start gap-5', !panel && 'lg:grid-cols-2')}>
        <Card className={panel ? 'p-4' : ''}>
          <Field label="Schema type">
            <Select value={type} onChange={setType} options={TYPE_OPTIONS} aria-label="Schema type" />
          </Field>
          <div className="mt-6 mb-4 flex items-baseline gap-2 border-b border-line pb-3">
            <h2 className="text-lg font-bold">{main}</h2>{sub && <span className="text-[12.5px] text-mute">{sub}</span>}
          </div>
          <motion.div key={type} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} className="grid grid-cols-6 gap-x-3 gap-y-4">
            {t.fields.map((f) => <FieldView key={f.k || f.group} f={f} v={v} set={set} isFilled={isFilled} data={data} />)}
          </motion.div>
          <div className="mt-6 grid gap-4 border-t border-line pt-4 text-[13px] sm:grid-cols-2">
            <div><div className="text-mute">Schema.org</div>{refs.s.map((x) => <a key={x} className="mr-3 font-semibold text-link hover:underline" href={`https://schema.org/${x}`} target="_blank" rel="noopener noreferrer">{x}</a>)}</div>
            <div><div className="text-mute">Google docs</div>{refs.g.length ? refs.g.map(([n, u]) => <a key={u} className="mr-3 font-semibold text-link hover:underline" href={`https://developers.google.com/search/docs/appearance/structured-data/${u}`} target="_blank" rel="noopener noreferrer">{n}</a>) : <span className="text-mute">No rich result</span>}</div>
          </div>
        </Card>

        <Card className={cn('lg:sticky lg:top-6', panel ? 'p-4' : 'pt-3')}>
          <UnderlineTabs value={tab} onChange={setTab} items={[['json', 'Code'], ['val', <>Check {vBadge}</>], ['cmp', 'Compare']]} />
          <div className="pt-4">
            {tab === 'json' && (
              <div className="grid gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="primary" size="sm" onClick={copy}><Copy className="size-3.5" /> Copy</Button>
                  <Button size="sm" onClick={google}><ExternalLink className="size-3.5" /> Google test</Button>
                  <Button size="sm" onClick={() => onValidate({ code: text })}><ShieldCheck className="size-3.5" /> Validator</Button>
                  <Button size="sm" variant="ghost" onClick={reset}><RotateCcw className="size-3.5" /> Reset</Button>
                  <span className="ml-auto"><Checkbox checked={tag} onChange={setTag} label="<script> tag" /></span>
                </div>
                <Code text={output} className="max-h-[60vh]" />
                <p className="text-[12.5px] text-mute">Paste into the page's <code>&lt;head&gt;</code> or your SEO plugin.</p>
              </div>
            )}
            {tab === 'val' && (validation ? <ValidationReport r={validation} compact /> : <p className="text-mute">Checking…</p>)}
            {tab === 'cmp' && <Compare data={data} existing={existing} cmpIndex={cmpIndex} setCmpIndex={setCmpIndex} keepExtra={keepExtra} setKeepExtra={setKeepExtra} json={json} oc={oldCounts[cmpIndex]} nc={validation} />}
          </div>
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ form fields
function FieldView({ f, v, set, isFilled, data }) {
  if (f.group) {
    return (
      <fieldset className="col-span-6 rounded-xl border border-line p-4 pt-2">
        <legend className="px-1.5 text-[12px] font-bold uppercase tracking-wider text-mute">{f.group}</legend>
        <div className="grid grid-cols-6 gap-x-3 gap-y-4">{f.fields.map((x) => <FieldView key={x.k} f={x} v={v} set={set} isFilled={isFilled} data={data} />)}</div>
      </fieldset>
    );
  }
  const span = f.full || f.type === 'repeat' || f.type === 'list' ? 'col-span-6' : f.w === 'third' ? 'col-span-6 sm:col-span-2' : 'col-span-6 sm:col-span-3';
  if (f.type === 'list') return <div className={span}><ListField f={f} arr={v[f.k]} set={set} /></div>;
  if (f.type === 'repeat') return <div className={span}><RepeatField f={f} arr={v[f.k]} set={set} /></div>;
  const val = v[f.k] ?? '';
  let hint = null;
  if (f.k === 'authorName' && v.authorSource) hint = `Source: ${v.authorSource}`;
  if (f.max) { const n = String(val).length; hint = <span className={n > f.max ? 'font-semibold text-bad' : ''}>{n} / {f.max}</span>; }
  if (f.type === 'date') {
    const d = data?.dates?.[DATE_SRC[f.k]];
    if (val && d && d.value === val) hint = `Found in ${d.source}`;
    else if (!val && data) hint = 'Not on the page';
  }
  return <div className={span}><Field label={f.label} hint={hint}><Control f={f} val={val} path={f.k} set={set} filled={isFilled(f.k)} /></Field></div>;
}

function Control({ f, val, path, set, filled }) {
  const tint = filled ? 'bg-green/25 border-ok/30' : '';
  if (f.type === 'select') {
    const opts = f.opts.map((o) => ({ value: o, label: o || '—' }));
    if (val && !f.opts.includes(val)) opts.push({ value: val, label: val });
    return <Select value={val} onChange={(x) => set(path, x)} options={opts} className={tint} aria-label={f.label} />;
  }
  if (f.type === 'textarea') return <Textarea rows={3} value={val} onChange={(e) => set(path, e.target.value)} className={tint} aria-label={f.label} />;
  if (f.type === 'date') {
    const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(val || '') || [];
    const write = (d, tm) => { const off = (/([+-]\d{2}:\d{2}|Z)$/.exec(val || '') || [])[1] || localOffset(); set(path, d ? (tm ? `${d}T${tm}:00${off}` : d) : ''); };
    return (
      <div className="grid grid-cols-[1fr_110px] gap-2">
        <Input type="date" value={m[1] || ''} onChange={(e) => write(e.target.value, m[2])} className={tint} aria-label={`${f.label} date`} />
        <Input type="time" value={m[2] || ''} onChange={(e) => write(m[1], e.target.value)} className={tint} aria-label={`${f.label} time`} />
      </div>
    );
  }
  return <Input value={val} onChange={(e) => set(path, e.target.value)} className={tint} aria-label={f.label} />;
}

const rowAnim = { initial: { opacity: 0, height: 0 }, animate: { opacity: 1, height: 'auto' }, exit: { opacity: 0, height: 0 }, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } };

function AddButton({ onClick, children }) {
  return (
    <motion.button type="button" onClick={onClick} whileTap={{ scale: 0.98 }}
      className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed border-line-2 py-2.5 text-[13px] font-semibold text-mute transition-colors hover:border-ink hover:bg-wash hover:text-ink">
      <Plus className="size-4" /> {children}
    </motion.button>
  );
}
function RemoveButton({ onClick }) {
  return <Tip content="Remove"><Button type="button" variant="ghost" size="icon" onClick={onClick} aria-label="Remove"><Trash2 className="size-4" /></Button></Tip>;
}

function ListField({ f, arr, set }) {
  const items = arr?.length ? arr : [''];
  const keys = useStableKeys(items.length);
  return (
    <Field label={f.label}>
      <AnimatePresence initial={false}>
        {items.map((x, i) => (
          <motion.div key={keys[i]} {...rowAnim} className="overflow-hidden">
            <div className="flex items-start gap-2 pb-2">
              <span className="w-5 pt-2.5 text-right font-mono text-[11.5px] text-faint">{i + 1}</span>
              <div className="flex-1">{f.textarea ? <Textarea rows={2} value={x} onChange={(e) => set(`${f.k}.${i}`, e.target.value)} aria-label={`${f.label} ${i + 1}`} />
                : <Input value={x} onChange={(e) => set(`${f.k}.${i}`, e.target.value)} aria-label={`${f.label} ${i + 1}`} />}</div>
              <RemoveButton onClick={() => { keys.remove(i); set(f.k, items.filter((_, j) => j !== i)); }} />
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      <AddButton onClick={() => set(f.k, [...items, ''])}>Add {f.label.replace(/s$/, '').toLowerCase()}</AddButton>
    </Field>
  );
}

function RepeatField({ f, arr, set }) {
  const items = arr?.length ? arr : [{}];
  const keys = useStableKeys(items.length);
  return (
    <div className="grid">
      <AnimatePresence initial={false}>
        {items.map((row, i) => (
          <motion.div key={keys[i]} {...rowAnim} className="overflow-hidden">
            <div className="mb-3 rounded-xl border border-line bg-wash/50 p-3.5">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-[12.5px] font-bold">{f.label} {i + 1}</span>
                <RemoveButton onClick={() => { keys.remove(i); set(f.k, items.filter((_, j) => j !== i)); }} />
              </div>
              <div className="grid gap-3">
                {f.sub.map((s) => <Field key={s.k} label={s.label}><Control f={s} val={row[s.k] || ''} path={`${f.k}.${i}.${s.k}`} set={set} /></Field>)}
              </div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      <AddButton onClick={() => set(f.k, [...items, {}])}>{f.add}</AddButton>
    </div>
  );
}

/** Stable React keys for a list whose items have no ids, so add/remove animate the right row. */
function useStableKeys(n) {
  const ref = useRef({ keys: [], next: 0 });
  const r = ref.current;
  while (r.keys.length < n) r.keys.push(r.next++);
  if (r.keys.length > n) r.keys.length = n;
  const keys = [...r.keys];
  keys.remove = (i) => { r.keys.splice(i, 1); };
  return keys;
}

// ------------------------------------------------------------ compare
function Compare({ data, existing, cmpIndex, setCmpIndex, keepExtra, setKeepExtra, json, oc, nc }) {
  if (!data) return <p className="text-mute">Fetch a URL to compare the page's current schema with the new one.</p>;
  const cur = existing[cmpIndex] || null;
  const A = flatten(cur?.node || {}); const B = flatten(json);
  const keys = [...new Set([...B.keys(), ...A.keys()])].filter((k) => k !== '@context');
  const rows = keys.map((k) => { const a = A.get(k); const b = B.get(k); return { k, a, b, st: a == null ? 'added' : b == null ? 'removed' : a === b ? 'same' : 'changed' }; });
  const by = (st) => rows.filter((r) => r.st === st);
  const added = by('added'); const changed = by('changed'); const removed = by('removed'); const same = by('same');
  const n = nc || { errors: 0, warnings: 0 };
  const bits = [];
  if (cur) {
    const de = (oc?.errors ?? 0) - n.errors;
    if (de > 0) bits.push(`fixes ${de} error${de > 1 ? 's' : ''}`); else if (de < 0) bits.push(`adds ${-de} error${de < -1 ? 's' : ''}`);
    if (added.length) bits.push(`adds ${added.length} propert${added.length > 1 ? 'ies' : 'y'}`);
    if (changed.length) bits.push(`changes ${changed.length}`);
    if (removed.length) bits.push(`drops ${removed.length}`);
  }
  const verdict = !cur ? (existing.length ? 'Nothing selected: everything is new.' : 'No schema on this page yet. Pure gain.') : bits.length ? `New code ${bits.join(', ')}.` : 'Same as the current code.';
  const good = !cur || (!removed.length && n.errors <= (oc?.errors ?? 0));
  const short = (x) => (x == null ? '' : x.length > 220 ? x.slice(0, 220) + '…' : x);
  const opts = [{ value: '-1', label: 'Nothing (treat as new)' }, ...existing.map((it, i) => ({ value: String(i), label: `Current ${it.type} (${it.format})` }))];

  const Section = ({ title, list, tone, render, open = true }) => list.length ? (
    <Disclosure defaultOpen={open} title={<span className="flex items-center gap-2"><span className={cn('h-3 w-3 rounded-[3px]', tone)} />{title} <span className="font-normal text-mute">{list.length}</span></span>}>
      <div className="divide-y divide-line">{list.map((r) => <div key={r.k} className="grid gap-1 px-3.5 py-2 text-[13px] break-words"><div className="font-mono text-[11.5px] text-mute">{prettyPath(r.k)}</div>{render(r)}</div>)}</div>
    </Disclosure>
  ) : null;

  return (
    <div className="grid gap-3">
      <Field label="Compare with"><Select value={String(cmpIndex)} onChange={(x) => setCmpIndex(Number(x))} options={opts} aria-label="Compare with" /></Field>
      <Checkbox checked={keepExtra} onChange={setKeepExtra} label="Keep current properties the form doesn't cover" />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Score title="On the page now" c={cur ? oc : null} n={A.size} />
        <ArrowRight className="size-4 text-faint" />
        <Score title="New" c={n} n={B.size} />
      </div>
      <p className={cn('rounded-xl px-3.5 py-2.5 font-semibold', good ? 'bg-green/60' : 'bg-petal/70')}>{verdict}</p>
      <Section title="Added" list={added} tone="bg-green" render={(r) => <div className="text-ok">+ {short(r.b)}</div>} />
      <Section title="Changed" list={changed} tone="bg-petal" render={(r) => <><div className="text-bad line-through decoration-1">{short(r.a)}</div><div className="text-ok">{short(r.b)}</div></>} />
      <Section title="Removed" list={removed} tone="bg-pink" render={(r) => <div className="text-bad line-through decoration-1">{short(r.a)}</div>} />
      <Section title="Unchanged" list={same} tone="bg-wash-2" open={false} render={(r) => <div>{short(r.b)}</div>} />
    </div>
  );
}
function Score({ title, c, n }) {
  return (
    <div className="grid gap-1.5 rounded-xl border border-line bg-wash/60 p-3">
      <div className="text-[12px] text-mute">{title}</div>
      {c ? <><Counts errors={c.errors} warnings={c.warnings} /><div className="text-[12px] text-mute">{n} properties</div></> : <div className="text-mute">No code</div>}
    </div>
  );
}
