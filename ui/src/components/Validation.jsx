import { AlertCircle, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Tag, Disclosure, Code, cn } from './ui.jsx';

export function Counts({ errors, warnings }) {
  return (
    <span className="inline-flex gap-1.5">
      <Tag tone={errors ? 'bad' : 'ok'}>{errors} error{errors === 1 ? '' : 's'}</Tag>
      <Tag tone={warnings ? 'warn' : 'mute'}>{warnings} warning{warnings === 1 ? '' : 's'}</Tag>
    </span>
  );
}

function Issues({ list }) {
  if (!list?.length) return null;
  return (
    <div className="grid gap-1 my-1">
      {list.map((i, k) => (
        <div key={k} className={cn('flex gap-2 rounded-lg px-2.5 py-1.5 text-[12.5px]', i.severity === 'error' ? 'bg-pink/35' : 'bg-petal/45')}>
          {i.severity === 'error' ? <AlertCircle className="mt-px size-3.5 shrink-0 text-bad" /> : <AlertTriangle className="mt-px size-3.5 shrink-0 text-bad/70" />}
          <span>{i.message}</span>
        </div>
      ))}
    </div>
  );
}

function Node({ n, nested }) {
  return (
    <div className={cn(nested ? 'ml-1 border-l-2 border-line pl-3' : 'px-4 py-2')}>
      <Issues list={n.issues} />
      <Row k="@type" v={<b>{n.type}</b>} />
      {n.id && <Row k="@id" v={<span className="font-mono text-[12px] break-all">{n.id}</span>} />}
      {n.props.map((p) => (
        <Row key={p.name} k={p.name} v={<>
          {(p.items || []).map((it, i) => (it.node ? <Node key={i} n={it.node} nested /> : <div key={i} className="break-words">{it.value.length > 400 ? it.value.slice(0, 400) + '…' : it.value}</div>))}
          <Issues list={p.issues} />
        </>} />
      ))}
    </div>
  );
}
function Row({ k, v }) {
  return (
    <div className="grid grid-cols-[minmax(100px,30%)_1fr] gap-3 border-b border-dashed border-line py-1.5 text-[13px] last:border-0">
      <div className="font-mono text-[12px] text-mute break-all">{k}</div>
      <div className="min-w-0">{v}</div>
    </div>
  );
}

export function ValidationReport({ r, compact }) {
  const pe = r.parseErrors || [];
  if (!r.items.length && !pe.length) return <p className="text-mute">No structured data found.</p>;
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {r.errors || r.warnings ? <Counts errors={r.errors} warnings={r.warnings} /> : <Tag tone="ok"><CheckCircle2 className="size-3" /> All good</Tag>}
        <span className="text-[12.5px] text-mute">{r.items.length} item{r.items.length === 1 ? '' : 's'} found</span>
      </div>
      <Issues list={pe.map((e) => ({ severity: 'error', message: e.message }))} />
      {r.items.map((it, i) => (
        <Disclosure key={i} defaultOpen={compact || r.items.length <= 3 || it.errors > 0}
          title={<span>{it.type} <span className="text-[12px] font-normal text-mute">· {it.format}</span></span>}
          right={<Counts errors={it.errors} warnings={it.warnings} />}>
          <Node n={it} />
        </Disclosure>
      ))}
      {(r.sources || []).filter((s) => s.raw).map((s, i) => (
        <Disclosure key={`s${i}`} title={<span className="text-[13px] font-medium text-mute">Source: {s.format} block {i + 1}{s.line ? ` (line ${s.line})` : ''}</span>}>
          <Code text={s.raw} className="m-3 max-h-80" />
        </Disclosure>
      ))}
    </div>
  );
}
