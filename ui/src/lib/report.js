// Client-ready Excel report for a bulk audit (and optionally generated JSON-LD):
//   Summary   – title banner, health score, key numbers, action plan
//   Pages     – one colour-coded row per URL, sorted by priority
//   Page types – what each type of page should have
//   JSON-LD   – ready-to-paste code per page (when generated)
import { buildXlsx, colName } from './xlsx.js';

// Palette (matches the app)
const C = {
  ink: '#17181C', ink2: '#2E3038', mute: '#5F6068', faint: '#8D8E96', line: '#E6E2DA', paper: '#FBFAF7', wash: '#F5F3EE',
  green: '#A3F7B5', petal: '#FFC8DD', pink: '#FFAFCC', icy: '#BDE0FE', sky: '#A2D2FF',
  okText: '#17663A', badText: '#9C1F4D', warnText: '#8A3A5C', infoText: '#1F5F9E',
};
const STATUS = { none: 'No schema', partial: 'Partial', complete: 'Complete', error: 'Failed to load' };
const TONE = {
  High: { fill: C.pink, color: C.badText }, Medium: { fill: C.petal, color: C.warnText }, Low: { fill: C.icy, color: C.infoText },
  Check: { fill: C.wash, color: C.mute }, Done: { fill: C.green, color: C.okText },
  none: { fill: C.pink, color: C.badText }, partial: { fill: C.petal, color: C.warnText }, complete: { fill: C.green, color: C.okText }, error: { fill: C.wash, color: C.mute },
};
const list = (a) => (a || []).join(' + ');
// Full, indented JSON. Excel can't hold more than 32,767 characters in a cell, and half a JSON is useless.
const fullJson = (graph) => { const s = JSON.stringify(graph, null, 2); return s.length < 32000 ? s : 'Too long for one Excel cell. Use the JSON or ZIP download for this page.'; };

/** "Passed" / "3 blanks to fill in" / what is wrong. */
export function validatorText(v) {
  if (!v) return 'Not checked';
  if (v.status === 'errors') return `${v.errors} error${v.errors === 1 ? '' : 's'}: ${v.issues.filter((i) => i.severity === 'error').map((i) => i.message).join('; ')}`;
  const tips = v.warnings ? ` ${v.warnings} optional suggestion${v.warnings === 1 ? '' : 's'}: ${v.issues.map((i) => i.message).join('; ')}` : '';
  return (v.status === 'blanks' ? `No errors. ${v.blanks} blank${v.blanks === 1 ? '' : 's'} to fill in.` : 'Passed, no errors.') + tips;
}
const validatorCell = (g, base) => ({ v: validatorText(g.validation), s: { ...base, ...(g.validation ? TONE[{ errors: 'High', blanks: 'Medium', passed: 'Done' }[g.validation.status]] : {}) } });

// Reusable cell styles
const cell = { border: true, valign: 'center' };
const chip = (t) => ({ ...cell, ...TONE[t], bold: true, align: 'center' });
const head = { fill: C.ink, color: '#FFFFFF', bold: true, valign: 'center', border: C.ink };
const zebra = (i) => (i % 2 ? { fill: C.paper } : {});

/** One plain-English instruction per page, plus a priority. */
export function advice(r) {
  if (r.status === 'error') return { priority: 'Check', todo: `Couldn't load: ${r.error || 'unknown error'}` };
  const low = r.noindex ? ' (page is noindex, so low priority)' : '';
  if (r.status === 'none') return { priority: r.noindex ? 'Low' : 'High', todo: `Add ${list(r.required)}${low}` };
  if (r.status === 'partial') return { priority: r.noindex ? 'Low' : 'High', todo: `Add missing ${list(r.missing)}${r.errorCount ? `, and fix ${r.errorCount} error${r.errorCount > 1 ? 's' : ''}` : ''}${low}` };
  if (r.errorCount) return { priority: 'Medium', todo: `Fix ${r.errorCount} error${r.errorCount > 1 ? 's' : ''} in the existing markup` };
  return { priority: 'Done', todo: r.missingRecommended?.length ? `Nothing required. Optional: ${list(r.missingRecommended)}` : 'Nothing to do' };
}

function healthScore(rs) {
  const ok = rs.filter((r) => r.status !== 'error');
  if (!ok.length) return 0;
  const n = (st) => ok.filter((r) => r.status === st).length;
  const invalid = ok.filter((r) => r.errorCount).length;
  return Math.max(0, Math.round(((n('complete') + n('partial') * 0.5) / ok.length) * 100 - (invalid / ok.length) * 10));
}

export function buildReport({ results, site = '', generated = null }) {
  const rs = results || [];
  const ok = rs.filter((r) => r.status !== 'error');
  const n = (st) => rs.filter((r) => r.status === st).length;
  const pct = (x) => (rs.length ? x / rs.length : 0); // 0 for an empty audit, never NaN
  const gen = new Map((generated || []).filter((g) => !g.error).map((g) => [g.url, g]));
  const score = healthScore(rs);
  const scoreTone = score >= 80 ? 'complete' : score >= 50 ? 'partial' : 'none';
  const verdict = score >= 80 ? 'In good shape' : score >= 50 ? 'Room to improve' : 'Lots of quick wins';
  const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  // ================= Summary =================
  const S = [];
  const merges = [];
  const heights = {};
  const row = (cells, h) => { S.push(cells); if (h) heights[S.length] = h; return S.length; };
  const span = (r, from, to) => merges.push(`${colName(from)}${r}:${colName(to)}${r}`);
  const W = 6; // columns used on the summary sheet
  const blank = (style) => Array.from({ length: W }, () => ({ v: '', s: style }));

  // Banner
  let r = row([{ v: 'Schema Markup Audit', s: { fill: C.ink, color: '#FFFFFF', bold: true, size: 20, valign: 'center', indent: 1 } }, ...blank({ fill: C.ink }).slice(1)], 40); span(r, 0, W - 1);
  r = row([{ v: `${site || 'Website'}  ·  ${today}  ·  ${rs.length.toLocaleString()} URLs checked`, s: { fill: C.ink, color: '#C9CBD3', size: 11, valign: 'center', indent: 1 } }, ...blank({ fill: C.ink }).slice(1)], 22); span(r, 0, W - 1);
  row([], 12);

  // Score + verdict
  r = row([{ v: 'SCHEMA HEALTH', s: { color: C.mute, bold: true, size: 9, valign: 'bottom' } }], 18);
  r = row([{ v: `${score} / 100`, s: { ...TONE[scoreTone], bold: true, size: 22, align: 'center', valign: 'center', border: true } },
    { v: verdict, s: { bold: true, size: 13, color: TONE[scoreTone].color, valign: 'center', indent: 1 } }], 36);
  span(r, 1, W - 1);
  row([{ v: 'Complete pages count fully, partial pages count half, and pages with broken markup lower the score.', s: { color: C.faint, italic: true, size: 9 } }], 16);
  span(S.length, 0, W - 1);
  row([], 10);

  // Key numbers (tiles)
  const tiles = [
    ['No schema', n('none'), 'none'], ['Partial', n('partial'), 'partial'], ['Complete', n('complete'), 'complete'],
    ['Has errors', ok.filter((x) => x.errorCount).length, ok.some((x) => x.errorCount) ? 'none' : 'error'],
    ['Needs review', ok.filter((x) => x.review?.length).length, 'Low'], ['Failed to load', n('error'), 'error'],
  ];
  // Zero counts stay neutral so only real problems are coloured.
  const tone = (v, t) => (v ? TONE[t] : { fill: C.wash, color: C.faint });
  row(tiles.map(([l, v, t]) => ({ v: l.toUpperCase(), s: { ...tone(v, t), bold: true, size: 9, align: 'center', valign: 'center', border: '#FFFFFF' } })), 20);
  row(tiles.map(([, v, t]) => ({ v, s: { ...tone(v, t), bold: true, size: 20, align: 'center', valign: 'center', border: '#FFFFFF' } })), 34);
  row(tiles.map(([, v]) => ({ v: `${Math.round(pct(v) * 100)}% of URLs`, s: { color: C.mute, size: 9, align: 'center' } })), 16);
  row([], 14);

  // Action plan
  const groups = new Map();
  for (const x of ok) {
    if (x.status === 'complete' && !x.errorCount) continue;
    const a = advice(x);
    const todo = a.todo.replace(/\s*\(page is noindex.*\)$/, '');
    const key = `${x.pageTypeLabel}|${todo}`;
    if (!groups.has(key)) groups.set(key, { type: x.pageTypeLabel, todo, priority: a.priority, count: 0 });
    groups.get(key).count++;
  }
  const order = { High: 0, Medium: 1, Low: 2 };
  const plan = [...groups.values()].sort((a, b) => order[a.priority] - order[b.priority] || b.count - a.count);
  r = row([{ v: 'Action plan', s: { bold: true, size: 14 } }, { v: 'Biggest wins first', s: { color: C.faint, size: 10, valign: 'bottom' } }], 24);
  row([{ v: 'Priority', s: head }, { v: 'Pages', s: { ...head, align: 'center' } }, { v: 'Page type', s: head }, { v: 'What to do', s: head }, { v: '', s: head }, { v: '', s: head }], 22);
  span(S.length, 3, W - 1);
  if (plan.length) {
    plan.forEach((p, i) => {
      const z = zebra(i);
      row([{ v: p.priority, s: chip(p.priority) }, { v: p.count, s: { ...cell, ...z, bold: true, align: 'center' } }, { v: p.type, s: { ...cell, ...z } },
        { v: p.todo, s: { ...cell, ...z, wrap: true } }, { v: '', s: { ...cell, ...z } }, { v: '', s: { ...cell, ...z } }], 22);
      span(S.length, 3, W - 1);
    });
  } else {
    row([{ v: 'Done', s: chip('Done') }, { v: '', s: cell }, { v: '', s: cell }, { v: 'Every page has the schema it needs.', s: cell }, { v: '', s: cell }, { v: '', s: cell }]);
    span(S.length, 3, W - 1);
  }
  row([], 14);

  // Legend + how to use
  row([{ v: 'How to read this report', s: { bold: true, size: 12 } }], 22);
  [['High', 'Missing schema Google needs. Fix first.'], ['Medium', 'Schema exists but has errors.'], ['Low', 'Page is set to noindex, so it matters less.'], ['Check', 'The page could not be loaded; check it manually.'], ['Done', 'Nothing required.']]
    .forEach(([k, d]) => { row([{ v: k, s: chip(k) }, { v: d, s: { color: C.ink2, valign: 'center', indent: 1 } }], 20); span(S.length, 1, W - 1); });
  row([], 10);
  [
    '1.  Open the "Pages" sheet and filter Priority to High.',
    '2.  Each row says exactly what to add to that page.',
    generated ? '3.  The "JSON-LD" sheet has ready-to-paste code. Replace any "TODO" values first.' : '3.  Use "Get code" in Schema Studio to generate ready-to-paste JSON-LD.',
    '4.  After publishing, test pages with Google\'s Rich Results Test.',
  ].forEach((t) => { row([{ v: t, s: { color: C.ink2 } }], 18); span(S.length, 0, W - 1); });

  // ================= Pages =================
  const prio = { High: 0, Medium: 1, Check: 2, Low: 3, Done: 4 };
  const pageRows = rs.map((x) => ({ x, a: advice(x) })).sort((p, q) => prio[p.a.priority] - prio[q.a.priority]).map(({ x, a }, i) => {
    const z = zebra(i);
    const g = gen.get(x.url);
    const top = (x.issues || []).find((iss) => iss.severity === 'error')?.message || '';
    const notes = [x.noindex ? 'noindex' : '', x.redirected ? `Redirects to ${x.finalUrl}` : '', x.canonicalMismatch ? `Canonical: ${x.canonical}` : ''].filter(Boolean).join('\n');
    const review = (x.review || []).map((f) => f.message).concat((g?.mismatches || []).map((m) => `Generated ${m.type} ${m.prop} "${m.value}" not found on page`)).join('\n');
    const base = { ...cell, ...z };
    const out = [
      { v: x.url.replace(/^https?:\/\/(www\.)?/, ''), link: x.finalUrl || x.url, s: { ...base, color: C.infoText, underline: true } },
      { v: a.priority, s: chip(a.priority) },
      { v: STATUS[x.status] || x.status, s: chip(x.status) },
      { v: x.pageTypeLabel || '', s: base },
      { v: a.todo, s: { ...base, wrap: true } },
      { v: list(x.existingTypes) || '(none)', s: { ...base, wrap: true, color: x.existingTypes?.length ? C.ink : C.faint } },
      { v: x.errorCount || 0, s: { ...base, align: 'center', ...(x.errorCount ? { color: C.badText, bold: true } : { color: C.faint }) } },
      { v: x.warningCount || 0, s: { ...base, align: 'center', color: x.warningCount ? C.warnText : C.faint } },
      { v: top, s: { ...base, wrap: true, color: C.badText } },
      { v: review, s: { ...base, wrap: true, ...(review ? { fill: '#EAF4FE' } : {}) } },
      { v: notes, s: { ...base, wrap: true, color: C.mute } },
      { v: x.published?.value?.slice(0, 10) || '', s: { ...base, align: 'center' } },
      { v: x.modified?.value?.slice(0, 10) || '', s: { ...base, align: 'center' } },
      { v: x.author || '', s: base },
      { v: x.wayback?.date || (x.wayback?.none ? 'Never saved' : ''), ...(x.wayback?.link ? { link: x.wayback.link } : {}), s: { ...base, align: 'center' } },
    ];
    if (generated) out.push(g ? { v: g.todos.length ? 'Needs input' : 'Ready', s: chip(g.todos.length ? 'Medium' : 'Done') } : { v: '', s: base });
    return out;
  });
  const pageCols = [
    { header: 'Page', width: 52 }, { header: 'Priority', width: 11 }, { header: 'Status', width: 14 }, { header: 'Page type', width: 20 },
    { header: 'What to do', width: 44 }, { header: 'Schema it has now', width: 30 }, { header: 'Errors', width: 9 }, { header: 'Warnings', width: 11 },
    { header: 'Main error', width: 44 }, { header: 'Needs review', width: 44 }, { header: 'Notes', width: 30 },
    { header: 'Published', width: 13 }, { header: 'Updated', width: 13 }, { header: 'Author', width: 26 }, { header: 'First seen (Wayback)', width: 20 },
  ];
  if (generated) pageCols.push({ header: 'Code', width: 13 });

  // ================= Page types =================
  const types = new Map();
  for (const x of ok) {
    const t = types.get(x.pageTypeLabel) || { label: x.pageTypeLabel, count: 0, work: 0, required: x.required || [] };
    t.count++; if (x.missing?.length) t.work++;
    types.set(x.pageTypeLabel, t);
  }
  const typeRows = [...types.values()].sort((a, b) => b.count - a.count).map((t, i) => {
    const z = zebra(i);
    const done = t.count - t.work;
    return [
      { v: t.label, s: { ...cell, ...z, bold: true } },
      { v: t.count, s: { ...cell, ...z, align: 'center' } },
      { v: t.work, s: t.work ? chip('High') : chip('Done') },
      { v: done / t.count, s: { ...cell, ...z, align: 'center' }, pct: true },
      { v: list(t.required), s: { ...cell, ...z, wrap: true } },
    ].map((c) => (c.pct ? { ...c, v: `${Math.round(c.v * 100)}%` } : c));
  });

  // ================= Before vs after =================
  // Per schema type: how many pages need it, have it now, and will have it after the generated code is added.
  const has = (x, t) => !(x.missing || []).includes(t) && (x.required || []).includes(t);
  const byType = new Map();
  for (const x of ok) {
    const g = gen.get(x.url);
    for (const t of x.required || []) {
      const b = byType.get(t) || { need: 0, now: 0, after: 0 };
      b.need++;
      if (has(x, t)) b.now++;
      if (has(x, t) || g?.types?.some((gt) => gt === t || gt.endsWith(t) || t.endsWith(gt))) b.after++;
      byType.set(t, b);
    }
  }
  const covTone = (v) => (v >= 0.8 ? 'complete' : v >= 0.5 ? 'partial' : 'none');
  const cmpTypeRows = [...byType].sort((a, b) => b[1].need - a[1].need).map(([t, b], i) => {
    const z = zebra(i);
    const now = b.now / b.need; const after = b.after / b.need;
    const row = [
      { v: t, s: { ...cell, ...z, bold: true } },
      { v: b.need, s: { ...cell, ...z, align: 'center' } },
      { v: `${b.now} (${Math.round(now * 100)}%)`, s: chip(covTone(now)) },
    ];
    if (generated) row.push({ v: `${b.after} (${Math.round(after * 100)}%)`, s: chip(covTone(after)) },
      { v: b.after - b.now ? `+${b.after - b.now}` : '–', s: { ...cell, ...z, align: 'center', bold: true, color: b.after > b.now ? C.okText : C.faint } });
    return row;
  });
  // Per page: what it has, what's correct, what's missing, and (with generated code) what gets added.
  const cmpPageRows = ok.map((x) => ({ x, a: advice(x) })).sort((p, q) => prio[p.a.priority] - prio[q.a.priority]).map(({ x }, i) => {
    const z = zebra(i);
    const g = gen.get(x.url);
    const correct = (x.required || []).filter((t) => has(x, t));
    const other = (x.existingTypes || []).filter((t) => !(x.required || []).includes(t));
    const row = [
      { v: x.url.replace(/^https?:\/\/(www\.)?/, ''), link: x.finalUrl || x.url, s: { ...cell, ...z, color: C.infoText, underline: true } },
      { v: x.pageTypeLabel || '', s: { ...cell, ...z } },
      { v: list(x.existingTypes) || '(none)', s: { ...cell, ...z, wrap: true, color: x.existingTypes?.length ? C.ink : C.faint } },
      { v: list(x.required), s: { ...cell, ...z, wrap: true } },
      correct.length ? { v: list(correct), s: { ...cell, fill: '#E4FBEA', color: C.okText, wrap: true } } : { v: '–', s: { ...cell, ...z, color: C.faint, align: 'center' } },
      x.missing?.length ? { v: list(x.missing), s: { ...cell, fill: '#FFE6EF', color: C.badText, bold: true, wrap: true } } : { v: 'Nothing', s: { ...cell, fill: '#E4FBEA', color: C.okText } },
      { v: list(other), s: { ...cell, ...z, wrap: true, color: C.mute } },
    ];
    if (generated) {
      row.push(g ? { v: list(g.newTypes || g.types.filter((t) => !(x.existingTypes || []).includes(t))) || 'No new types', s: { ...cell, fill: '#EAF4FE', color: C.infoText, wrap: true } } : { v: 'Not generated', s: { ...cell, ...z, color: C.faint } },
        g ? { v: list(g.types), s: { ...cell, ...z, wrap: true } } : { v: '', s: { ...cell, ...z } });
    }
    return row;
  });
  const cmpRows = [
    ...cmpTypeRows,
    [],
    [{ v: 'Page by page', s: { bold: true, size: 13 } }],
    [
      ...['Page', 'Page type', 'Has now', 'Should have', 'Already correct', 'Missing', 'Other schema on page'].map((h) => ({ v: h, s: head })),
      ...(generated ? ['Will be added', 'After the fix'].map((h) => ({ v: h, s: head })) : []),
    ],
    ...cmpPageRows,
  ];
  const cmpHeight = { [cmpTypeRows.length + 3]: 22, [cmpTypeRows.length + 4]: 26 };

  const sheets = [
    { name: 'Summary', columns: [{ width: 20 }, { width: 16 }, { width: 22 }, { width: 18 }, { width: 18 }, { width: 18 }], rows: S, noHeader: true, filter: false, merges, heights, gridlines: false, tab: C.ink },
    { name: 'Pages', columns: pageCols, rows: pageRows, headerStyle: head, gridlines: false, tab: C.pink, cellStyle: { size: 10 } },
    {
      name: 'Before vs after', gridlines: false, tab: C.sky, filter: false, headerStyle: head, cellStyle: { size: 10 }, heights: cmpHeight,
      columns: [
        { header: 'Schema type', width: 44 }, { header: 'Pages that need it', width: 18 }, { header: 'Have it now', width: 22 },
        { header: generated ? 'After the fix' : '', width: 22 }, { header: generated ? 'Gained' : '', width: 18 }, { header: '', width: 26 }, { header: '', width: 28 },
        ...(generated ? [{ header: '', width: 28 }, { header: '', width: 34 }] : []),
      ],
      rows: cmpRows,
    },
    { name: 'Page types', columns: [{ header: 'Page type', width: 26 }, { header: 'Pages', width: 10 }, { header: 'Need work', width: 12 }, { header: 'Covered', width: 11 }, { header: 'Should have', width: 44 }], rows: typeRows, headerStyle: head, gridlines: false, tab: C.icy, filter: false },
  ];
  if (generated) {
    const ready = (generated || []).filter((g) => !g.error);
    sheets.push({
      name: 'JSON-LD', headerStyle: head, gridlines: false, tab: C.green,
      columns: [{ header: 'Page', width: 52 }, { header: 'Schema types', width: 32 }, { header: 'Fill in before publishing', width: 40 }, { header: 'Validator', width: 34 }, { header: 'Full JSON-LD', width: 100 }],
      // Tall rows so the code is readable (409pt is Excel's limit).
      heights: Object.fromEntries(ready.map((g, i) => [i + 2, Math.min(409, 12 * fullJson(g.jsonld).split('\n').length + 6)])),
      rows: ready.map((g, i) => {
        const z = zebra(i);
        return [
          { v: g.url.replace(/^https?:\/\/(www\.)?/, ''), link: g.url, s: { ...cell, ...z, color: C.infoText, underline: true } },
          { v: list(g.types), s: { ...cell, ...z, wrap: true } },
          g.todos.length ? { v: g.todos.join('\n'), s: { ...cell, fill: '#FFF0F5', color: C.warnText, wrap: true } } : { v: 'Nothing, ready to paste', s: chip('Done') },
          validatorCell(g, { ...cell, ...z, wrap: true }),
          { v: fullJson(g.jsonld), s: { ...cell, ...z, font: 'Consolas', size: 9, color: C.ink2, wrap: true } },
        ];
      }),
    });
  }
  return buildXlsx(sheets);
}
