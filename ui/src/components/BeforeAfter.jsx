// Before/after comparison for one page in Bulk audit: the page's current
// structured data vs the generated code, matched type by type, property by property.
import { ArrowRight } from 'lucide-react';
import { Tag, Disclosure, cn } from './ui.jsx';
import { flatten, typeMatch, prettyPath } from '../lib/forms.js';

const typeOf = (n) => [].concat(n?.['@type'] || []).join(', ') || '(untyped)';
const short = (x) => (x == null ? '' : x.length > 200 ? x.slice(0, 200) + '…' : x);

function diff(before, after) {
  const A = flatten(before || {}); const B = flatten(after || {});
  const rows = [...new Set([...B.keys(), ...A.keys()])].filter((k) => k !== '@context').map((k) => {
    const a = A.get(k); const b = B.get(k);
    return { k, a, b, st: a == null ? 'added' : b == null ? 'removed' : a === b ? 'same' : 'changed' };
  });
  const by = (st) => rows.filter((r) => r.st === st);
  return { added: by('added'), changed: by('changed'), removed: by('removed'), same: by('same') };
}

/** Pair each generated node with the best-matching node already on the page. */
function pair(existing, generated) {
  const used = new Set();
  const pairs = generated.map((g) => {
    let best = -1; let score = 0;
    existing.forEach((e, i) => { if (used.has(i)) return; const s = typeMatch(typeOf(e), typeOf(g)); if (s > score) { score = s; best = i; } });
    if (best >= 0 && score >= 2) used.add(best);
    return { type: typeOf(g), before: best >= 0 && score >= 2 ? existing[best] : null, after: g };
  });
  const leftovers = existing.filter((_, i) => !used.has(i)).map((e) => ({ type: typeOf(e), before: e, after: null }));
  return [...pairs, ...leftovers];
}

export default function BeforeAfter({ it }) {
  const existing = it.existing || [];
  const generated = [].concat(it.jsonld?.['@graph'] || it.jsonld || []);
  const pairs = pair(existing, generated);
  const totals = pairs.reduce((t, p) => {
    if (!p.after) return t;
    const d = diff(p.before, p.after);
    t.added += d.added.length; t.changed += d.changed.length; t.removed += d.removed.length;
    return t;
  }, { added: 0, changed: 0, removed: 0 });
  const dropped = pairs.filter((p) => !p.after);
  const fixed = (it.types || []).filter((t) => (it.newTypes || []).includes(t));

  return (
    <div className="grid gap-4">
      {/* Types: now → after */}
      <div className="grid items-start gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <div className="rounded-xl border border-line bg-wash/60 p-3.5">
          <div className="text-[12px] font-semibold text-mute">On the page now</div>
          <div className="mt-2 flex flex-wrap gap-1">{(it.existingTypes || []).length ? it.existingTypes.slice(0, 12).map((t) => <Tag key={t} tone="line">{t}</Tag>) : <span className="text-[13px] text-faint">No schema</span>}</div>
        </div>
        <ArrowRight className="mt-6 hidden size-4 text-faint sm:block" />
        <div className="rounded-xl border border-line bg-card p-3.5">
          <div className="text-[12px] font-semibold text-mute">With the new code</div>
          <div className="mt-2 flex flex-wrap gap-1">{(it.types || []).map((t) => <Tag key={t} tone={(it.newTypes || []).includes(t) ? 'new' : 'line'}>{t}{(it.newTypes || []).includes(t) ? ' · new' : ''}</Tag>)}</div>
        </div>
      </div>

      <p className={cn('rounded-xl px-4 py-3 text-[13.5px] font-semibold', dropped.length ? 'bg-petal/70' : 'bg-green/60')}>
        {fixed.length ? `Adds ${fixed.join(', ')}. ` : ''}
        {totals.added} propert{totals.added === 1 ? 'y' : 'ies'} added, {totals.changed} changed{totals.removed ? `, ${totals.removed} not carried over` : ''}.
        {dropped.length ? ` ${dropped.length} existing block${dropped.length > 1 ? 's are' : ' is'} not in the new code.` : ''}
      </p>

      {pairs.map((p, i) => {
        if (!p.after) {
          return (
            <Disclosure key={i} title={<span className="flex items-center gap-2">{p.type} <Tag tone="warn">only on the page now</Tag></span>}>
              <p className="px-3.5 py-3 text-[13px] text-mute">The new code doesn't include this block. Keep it on the page if it's still accurate, or remove it if the new code replaces it.</p>
            </Disclosure>
          );
        }
        const d = diff(p.before, p.after);
        const status = !p.before ? <Tag tone="new">new</Tag> : d.added.length || d.changed.length || d.removed.length ? <Tag tone="info">updated</Tag> : <Tag tone="ok">unchanged</Tag>;
        const counts = p.before ? <span className="text-[12px] font-normal text-mute">+{d.added.length} ~{d.changed.length} −{d.removed.length}</span> : <span className="text-[12px] font-normal text-mute">{d.added.length} properties</span>;
        return (
          <Disclosure key={i} defaultOpen={i === 0 || !p.before} title={<span className="flex flex-wrap items-center gap-2">{p.type} {status}</span>} right={counts}>
            <div className="divide-y divide-line">
              {[...d.added.map((r) => ['added', r]), ...d.changed.map((r) => ['changed', r]), ...d.removed.map((r) => ['removed', r])].map(([st, r]) => (
                <div key={st + r.k} className="grid gap-1 px-3.5 py-2 text-[13px] break-words">
                  <div className="flex items-center gap-2 font-mono text-[11.5px] text-mute">
                    <span className={cn('h-2.5 w-2.5 rounded-[3px]', st === 'added' ? 'bg-[#5fd47e]' : st === 'changed' ? 'bg-petal' : 'bg-[#ff8fb6]')} />{prettyPath(r.k)}
                  </div>
                  {st !== 'added' && <div className="text-bad line-through decoration-1">{short(r.a)}</div>}
                  {st !== 'removed' && <div className={/^TODO/.test(r.b) ? 'font-semibold text-bad' : 'text-ok'}>{short(r.b)}</div>}
                </div>
              ))}
              {d.same.length > 0 && <div className="px-3.5 py-2 text-[12.5px] text-mute">{d.same.length} propert{d.same.length === 1 ? 'y' : 'ies'} unchanged</div>}
            </div>
          </Disclosure>
        );
      })}
    </div>
  );
}

/** Many pages: one row each, current types → types after the new code. */
export function BeforeAfterTable({ items }) {
  return (
    <div className="overflow-hidden rounded-xl border border-line">
      <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1.4fr)] gap-3 bg-wash px-4 py-2 text-[11.5px] font-bold uppercase tracking-wider text-mute sm:grid">
        <span>Page</span><span>Has now</span><span>After the new code</span>
      </div>
      <div className="max-h-80 divide-y divide-line overflow-y-auto">
        {items.map((i) => (
          <div key={i.url} className="grid gap-1.5 px-4 py-2.5 text-[12.5px] sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_minmax(0,1.4fr)] sm:gap-3">
            <span className="truncate font-semibold" title={i.url}>{i.url.replace(/^https?:\/\/(www\.)?/, '')}</span>
            <span className="flex flex-wrap content-start items-start gap-1">{(i.existingTypes || []).length ? i.existingTypes.slice(0, 6).map((t) => <Tag key={t} tone="line">{t}</Tag>) : <span className="text-faint">None</span>}</span>
            <span className="flex flex-wrap content-start items-start gap-1">{(i.newTypes || []).length ? i.newTypes.map((t) => <Tag key={t} tone="new">+ {t}</Tag>) : <span className="text-faint">Nothing new</span>}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
