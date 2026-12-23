// Pull every structured-data block out of an HTML page: JSON-LD scripts and
// Microdata (itemscope/itemprop trees converted to JSON-LD-shaped objects).

import { parseAttrs, decode, scripts } from './html.js';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param']);
const URL_ATTR = { a: 'href', area: 'href', link: 'href', img: 'src', audio: 'src', video: 'src', source: 'src', iframe: 'src', embed: 'src', track: 'src', object: 'data' };

export function parseJsonLd(raw) {
  const s = raw.trim().replace(/^<!\[CDATA\[|\]\]>$/g, '').replace(/^\s*<!--|-->\s*$/g, '').trim();
  if (!s) return { ok: false, error: 'Empty JSON-LD block' };
  try { return { ok: true, data: JSON.parse(s) }; } catch (e1) {
    try {
      const s2 = s.replace(/,\s*([}\]])/g, '$1').replace(/[\u0000-\u001F]+/g, ' ');
      return { ok: true, data: JSON.parse(s2), lenient: true };
    } catch {
      if (/&(quot|#34|#x22);/i.test(s)) return { ok: false, error: 'the quotes are written as &quot; (HTML-escaped), so search engines can\'t read it' };
      return { ok: false, error: e1.message };
    }
  }
}

function lineAt(html, idx) {
  let n = 1;
  for (let i = 0; i < idx; i++) if (html.charCodeAt(i) === 10) n++;
  return n;
}

function schemaType(itemtype) {
  return (itemtype || '').split(/\s+/).filter(Boolean)
    .map((t) => t.replace(/^https?:\/\/(www\.)?schema\.org\//i, '').replace(/\/$/, ''));
}

function addProp(item, names, value) {
  for (const n of names.split(/\s+/).filter(Boolean)) {
    const k = n.replace(/^https?:\/\/(www\.)?schema\.org\//i, '');
    if (k in item) item[k] = [].concat(item[k], value);
    else item[k] = value;
  }
}

/** Convert Microdata in `html` to an array of top-level items. */
export function parseMicrodata(html) {
  if (!/\bitemscope\b/i.test(html)) return [];
  const clean = html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  const tops = [];
  const stack = []; // { tag, item?, prop?, text? }
  const textCaptures = () => stack.filter((e) => e.text !== undefined);
  const re = /<(\/?)([a-zA-Z][\w:-]*)\b([^>]*)>|([^<]+)/g;
  let m;
  const currentItem = () => { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].item) return stack[i].item; return null; };

  while ((m = re.exec(clean))) {
    if (m[4] !== undefined) { const t = m[4]; for (const e of textCaptures()) e.text += t; continue; }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();
    if (closing) {
      // pop to the matching tag
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag !== tag) continue;
        while (stack.length > i) finish(stack.pop());
        break;
      }
      continue;
    }
    const a = parseAttrs(`<${tag}${m[3]}>`);
    const parent = currentItem();
    const entry = { tag };
    if ('itemscope' in a) {
      const item = {};
      const types = schemaType(a.itemtype);
      if (types.length) item['@type'] = types.length === 1 ? types[0] : types;
      if (a.itemid) item['@id'] = a.itemid;
      entry.item = item;
      if (a.itemprop && parent) addProp(parent, a.itemprop, item);
      else if (!a.itemprop) tops.push(item);
      else tops.push(item);
    } else if (a.itemprop && parent) {
      const val = a.content ?? (tag === 'time' ? a.datetime : undefined) ?? (URL_ATTR[tag] ? a[URL_ATTR[tag]] : undefined) ?? ((tag === 'data' || tag === 'meter') ? a.value : undefined);
      if (val !== undefined) addProp(parent, a.itemprop, decode(val).trim());
      else if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) { entry.prop = a.itemprop; entry.parent = parent; entry.text = ''; }
    }
    if (VOID.has(tag) || /\/\s*$/.test(m[3])) { finish(entry); continue; }
    stack.push(entry);
  }
  while (stack.length) finish(stack.pop());

  function finish(e) {
    if (e.prop && e.parent) addProp(e.parent, e.prop, decode(e.text.replace(/\s+/g, ' ')).trim());
  }
  return tops;
}

/** All structured data on a page, as validator-ready blocks. */
export function extractBlocks(html) {
  const blocks = [];
  for (const m of scripts(html)) {
    const attrs = parseAttrs(`<script ${m.attrs}>`);
    if (!/application\/ld\+json/i.test(attrs.type || '')) continue;
    const p = parseJsonLd(m.body);
    const line = lineAt(html, m.index);
    blocks.push(p.ok ? { format: 'JSON-LD', data: p.data, lenient: p.lenient, line, raw: m.body.trim() } : { format: 'JSON-LD', error: `Invalid JSON-LD (line ${line}): ${p.error}`, line, raw: m.body.trim() });
  }
  const md = parseMicrodata(html);
  if (md.length) blocks.push({ format: 'Microdata', data: md });
  return blocks;
}

/** Parse a pasted snippet: raw JSON-LD, or HTML containing markup. */
export function blocksFromSnippet(code) {
  const s = String(code || '').trim();
  if (!s) return [];
  if (/^[[{]/.test(s)) {
    const p = parseJsonLd(s);
    return [p.ok ? { format: 'JSON-LD', data: p.data, lenient: p.lenient, raw: s } : { format: 'JSON-LD', error: `Invalid JSON: ${p.error}`, raw: s }];
  }
  return extractBlocks(s);
}
