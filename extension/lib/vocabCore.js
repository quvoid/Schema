// Schema.org vocabulary-backed validation, modelled on validator.schema.org:
// unknown types, properties not defined for a type (with inheritance), values
// whose @type is outside the property's range, bad enumeration members, and
// malformed dates/numbers/URLs. Google rich-result requirements are layered on
// top via validateEntity() from schemaTypes.js.

import { normalizeType, validateEntity } from './schemaTypes.js';


const classes = new Map();   // name -> { parents: [] }
const props = new Map();     // name -> { domains: [], ranges: [], supersededBy }
const enumMember = new Map(); // member name -> [enum type names]
const ancestorCache = new Map();
let loaded = false;
let version = null;

const DATA_TYPES = new Set(['Text', 'URL', 'Number', 'Integer', 'Float', 'Boolean', 'Date', 'DateTime', 'Time', 'DataType', 'CssSelectorType', 'XPathType', 'PronounceableText']);
const ids = (v) => [].concat(v || []).map((x) => String(x['@id'] || x).replace(/^schema:/, ''));

/** Build lookup tables from the schema.org JSON-LD vocabulary (parsed object). */
export function initVocab(vocab) {
  const graph = vocab['@graph'];
  for (const n of graph) {
    const id = String(n['@id']);
    if (!id.startsWith('schema:')) continue;
    const name = id.slice(7);
    const types = [].concat(n['@type']);
    if (types.includes('rdfs:Class') || types.includes('schema:DataType')) {
      classes.set(name, { parents: ids(n['rdfs:subClassOf']).filter((p) => !p.includes(':')) });
    }
    if (types.includes('rdf:Property')) {
      props.set(name, {
        domains: ids(n['schema:domainIncludes']),
        ranges: ids(n['schema:rangeIncludes']),
        supersededBy: ids(n['schema:supersededBy'])[0] || null,
      });
    }
    // Enumeration members are typed with their enumeration class.
    const enumTypes = types.filter((t) => t.startsWith('schema:')).map((t) => t.slice(7)).filter((t) => t !== 'DataType');
    if (enumTypes.length && !types.includes('rdfs:Class') && !types.includes('rdf:Property')) enumMember.set(name, enumTypes);
  }
  // Data types: Number, Text... are instances of DataType; give them a parent chain.
  for (const t of ['Float', 'Integer']) if (classes.has(t) && !classes.get(t).parents.length) classes.get(t).parents.push('Number');
  version = 'latest';
  loaded = true;
  return { classes: classes.size, properties: props.size };
}

export const vocabReady = () => loaded;
export const vocabStats = () => ({ loaded, classes: classes.size, properties: props.size, version });

export function ancestors(type) {
  if (ancestorCache.has(type)) return ancestorCache.get(type);
  const out = new Set([type]);
  const stack = [type];
  while (stack.length) {
    for (const p of classes.get(stack.pop())?.parents || []) if (!out.has(p)) { out.add(p); stack.push(p); }
  }
  ancestorCache.set(type, out);
  return out;
}
const isSub = (t, r) => ancestors(t).has(r);
const isEnum = (t) => classes.has(t) && isSub(t, 'Enumeration');

export function isKnownType(t) { return classes.has(t); }

/** Properties valid on a type (own + inherited), sorted. */
export function propertiesFor(type) {
  const anc = ancestors(type);
  return [...props].filter(([, p]) => p.domains.some((d) => anc.has(d)) && !p.supersededBy).map(([n]) => n).sort();
}

// ------------------------------------------------------------ value checks

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DT = /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const ISO_TIME = /^\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const DURATION = /^P(?!$)(\d+(\.\d+)?Y)?(\d+(\.\d+)?M)?(\d+(\.\d+)?W)?(\d+(\.\d+)?D)?(T(?=\d)(\d+(\.\d+)?H)?(\d+(\.\d+)?M)?(\d+(\.\d+)?S)?)?$/;

function enumName(v) {
  const m = /^(?:https?:\/\/schema\.org\/|schema:)?([A-Za-z][A-Za-z0-9]*)$/.exec(String(v).trim());
  return m ? m[1] : null;
}

function checkScalar(prop, value, ranges) {
  const s = String(value).trim();
  if (s.startsWith('TODO')) return { severity: 'warning', message: `"${prop}" still holds a placeholder: ${s}` };
  if (!ranges.length) return null;
  const textish = ranges.some((r) => r === 'Text' || r === 'URL' || r === 'PronounceableText' || r === 'CssSelectorType' || r === 'XPathType');
  // Enumerations: "InStock" / "https://schema.org/InStock"
  const enums = ranges.filter(isEnum);
  if (enums.length) {
    const n = enumName(s);
    const memberOf = n && enumMember.get(n);
    if (memberOf && memberOf.some((t) => enums.some((e) => isSub(t, e)))) return null;
    if (!textish && !ranges.some((r) => DATA_TYPES.has(r))) {
      const examples = [...enumMember].filter(([, ts]) => ts.some((t) => enums.includes(t))).slice(0, 6).map(([m]) => m);
      return { severity: 'error', message: `"${s}" is not a valid value for "${prop}". Expected a ${enums.join('/')} value such as ${examples.map((e) => 'https://schema.org/' + e).join(', ')}` };
    }
  }
  if (textish) {
    if (ranges.length === 1 && ranges[0] === 'URL' && !/^(https?:)?\/\/|^\/|^[a-z][\w+.-]*:/i.test(s)) {
      return { severity: 'warning', message: `"${prop}" expects a URL but got "${s.slice(0, 80)}"` };
    }
    return null;
  }
  const onlyData = ranges.every((r) => DATA_TYPES.has(r) || isEnum(r));
  if (!onlyData) return null; // a string is accepted for entity-typed properties (validator.schema.org behaviour)
  const want = new Set(ranges);
  const ok =
    (want.has('Date') && ISO_DATE.test(s)) ||
    (want.has('DateTime') && ISO_DT.test(s)) ||
    (want.has('Time') && ISO_TIME.test(s)) ||
    ((want.has('Number') || want.has('Float')) && /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) ||
    (want.has('Integer') && /^-?\d+$/.test(s)) ||
    (want.has('Boolean') && /^(true|false|https?:\/\/schema\.org\/(True|False))$/i.test(s)) ||
    (prop === 'duration' || /Time$/.test(prop)) && DURATION.test(s);
  if (ok) return null;
  if ((want.has('Duration') || /^(duration|totalTime|cookTime|prepTime|performTime|timeRequired)$/.test(prop)) && DURATION.test(s)) return null;
  const label = [...want].filter((r) => DATA_TYPES.has(r)).join(' or ');
  const fmt = want.has('Date') || want.has('DateTime') ? ' (ISO 8601, e.g. 2024-05-01 or 2024-05-01T09:00:00+00:00)' : '';
  return { severity: 'error', message: `Invalid value "${s.slice(0, 60)}" for "${prop}": expected ${label}${fmt}` };
}

// ------------------------------------------------------------ tree validation

function propName(k) {
  return k.replace(/^https?:\/\/schema\.org\//i, '').replace(/^schema:/i, '');
}

/**
 * Validate a JSON-LD value and return a display tree:
 * { type, id, issues: [], props: [{ name, value? , node?, issues: [] }] }
 */
function validateNode(node, ctx, depth = 0) {
  const types = [].concat(node['@type'] || []).map(normalizeType);
  const out = { type: types.join(', ') || '(no @type)', id: node['@id'] || null, issues: [], props: [] };
  const err = (target, severity, message) => { target.issues.push({ severity, message }); ctx[severity === 'error' ? 'errors' : 'warnings']++; };

  if (depth > 25) return out;
  const unknown = types.filter((t) => !/[:/]/.test(t) && !classes.has(t));
  for (const t of unknown) {
    const guess = suggest(t, [...classes.keys()]);
    err(out, 'error', `"${t}" is not a known schema.org type${guess ? `. Did you mean "${guess}"?` : ''}`);
  }
  const known = types.filter((t) => classes.has(t));

  // Google rich-result checks for this node
  const googleNested = /^(Offer|AggregateOffer|AggregateRating|Review|VideoObject|Event|Product|Recipe|JobPosting|Question|Answer|ListItem|HowToStep)$/;
  if (known.length && (depth === 0 || known.some((t) => googleNested.test(t)))) for (const i of validateEntity(node)) if (depth === 0 || i.severity === 'error') err(out, i.severity, `Google rich results: ${i.message.replace(/^\S+ is /, '')}`);

  for (const [rawKey, rawVal] of Object.entries(node)) {
    if (rawKey.startsWith('@')) continue;
    const key = propName(rawKey);
    const row = { name: key, issues: [] };
    out.props.push(row);
    if (/[:/]/.test(key)) continue; // other vocabularies: ignore
    if (/^[a-z][A-Za-z]*-(input|output)$/.test(key)) { row.items = [{ value: String(rawVal) }]; continue; } // Action property annotations
    const def = props.get(key);
    if (!def) {
      const guess = suggest(key, known.length ? propertiesFor(known[0]) : [...props.keys()]);
      err(row, 'error', `"${key}" is not a schema.org property${guess ? `. Did you mean "${guess}"?` : ''}`);
    } else {
      if (known.length && !known.some((t) => def.domains.some((d) => isSub(t, d)))) {
        err(row, 'error', `The property ${key} is not recognized by schema.org for an object of type ${known.join(', ')}`);
      }
      if (def.supersededBy) err(row, 'warning', `"${key}" is superseded; use "${def.supersededBy}" instead`);
    }
    const ranges = def?.ranges || [];
    const values = Array.isArray(rawVal) ? rawVal : [rawVal];
    row.items = [];
    for (const v of values) {
      if (v == null || v === '') { err(row, 'warning', `"${key}" is empty`); continue; }
      if (typeof v === 'object') {
        if ('@value' in v) { row.items.push({ value: String(v['@value']) }); const i = checkScalar(key, v['@value'], ranges); if (i) err(row, i.severity, i.message); continue; }
        if (!v['@type']) {
          if (v['@id'] && Object.keys(v).length === 1) { row.items.push({ value: `→ ${v['@id']}`, ref: true }); continue; }
          if (ranges.length && !ranges.some((r) => DATA_TYPES.has(r))) err(row, 'warning', `Nested object in "${key}" has no @type (expected ${ranges.slice(0, 4).join(' or ')})`);
        } else if (ranges.length) {
          const vt = [].concat(v['@type']).map(normalizeType).filter((t) => classes.has(t));
          if (vt.length && !vt.some((t) => isSub(t, 'Role') || ranges.some((r) => isSub(t, r)))) {
            err(row, 'error', `The type ${vt.join(', ')} is not a valid type for the property ${key} (expected ${ranges.slice(0, 6).join(', ')})`);
          }
        }
        row.items.push({ node: validateNode(v, ctx, depth + 1) });
      } else {
        row.items.push({ value: String(v) });
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          const i = checkScalar(key, v, ranges);
          if (i) err(row, i.severity, i.message);
        }
      }
    }
  }
  return out;
}

function suggest(word, candidates) {
  const w = word.toLowerCase();
  let best = null; let bestD = Infinity;
  for (const c of candidates) {
    const cl = c.toLowerCase();
    if (cl === w) return c;
    if (Math.abs(cl.length - w.length) > 3) continue;
    const d = lev(w, cl);
    if (d < bestD) { bestD = d; best = c; }
  }
  return bestD <= Math.max(1, Math.floor(w.length / 3)) ? best : null;
}
function lev(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]; dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

function contextOk(ctxVal) {
  const s = JSON.stringify(ctxVal || '');
  return /schema\.org/i.test(s);
}

/** Split JSON-LD data into top-level items (handles arrays and @graph). */
function topItems(data, inheritedCtx) {
  const out = [];
  const visit = (n, ctx) => {
    if (Array.isArray(n)) return n.forEach((x) => visit(x, ctx));
    if (!n || typeof n !== 'object') return;
    const c = n['@context'] ?? ctx;
    if (Array.isArray(n['@graph'])) return n['@graph'].forEach((x) => visit(x, c));
    out.push({ node: n, context: c });
  };
  visit(data, inheritedCtx);
  return out;
}

/**
 * Validate a list of structured data blocks:
 * [{ format: 'JSON-LD'|'Microdata', data?, error?, raw? }]
 */
export function validateBlocks(blocks) {
  const items = [];
  const parseErrors = [];
  let errors = 0; let warnings = 0;
  for (const b of blocks) {
    if (b.error) { parseErrors.push({ format: b.format, message: b.error, line: b.line }); errors++; continue; }
    for (const { node, context } of topItems(b.data)) {
      const ctx = { errors: 0, warnings: 0 };
      const tree = validateNode(node, ctx);
      if (b.format === 'JSON-LD' && !contextOk(context)) {
        tree.issues.unshift({ severity: 'error', message: 'Missing or non-schema.org "@context" (use "https://schema.org")' });
        ctx.errors++;
      }
      if (b.lenient) { tree.issues.unshift({ severity: 'warning', message: 'JSON has syntax errors (e.g. trailing commas) that strict parsers reject' }); ctx.warnings++; }
      items.push({ format: b.format, ...tree, errors: ctx.errors, warnings: ctx.warnings });
      errors += ctx.errors; warnings += ctx.warnings;
    }
  }
  return { items, parseErrors, errors, warnings };
}

/** Flat issue list for one JSON-LD entity (used by bulk scans). */
export function vocabIssues(entity) {
  if (!loaded) return [];
  const ctx = { errors: 0, warnings: 0 };
  const tree = validateNode(entity, ctx);
  const flat = [];
  const walk = (n, trail) => {
    for (const i of n.issues) flat.push({ ...i, type: n.type, message: `${trail}: ${i.message}` });
    for (const p of n.props) {
      for (const i of p.issues) flat.push({ ...i, type: n.type, message: `${trail}.${p.name}: ${i.message}` });
      for (const it of p.items || []) if (it.node) walk(it.node, `${trail}.${p.name}`);
    }
  };
  walk(tree, tree.type);
  return flat;
}
