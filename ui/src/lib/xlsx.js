// Minimal, dependency-free .xlsx writer (works in browsers and Node).
// Sheets: [{ name, columns: [{ header, width, wrap }], rows: [[...]], freeze, filter, noHeader,
//            merges: ['A1:F1'], heights: { rowNumber: points }, headerStyle, tab: '#hex' }]
// Cells: strings, numbers, booleans, or { v, s: style, link: url }.
// Style: { bold, italic, size, color, fill, border, align: 'left'|'center'|'right', valign, wrap, font: 'Consolas', indent }
// Legacy shorthands still work: { fill: 'ok'|'warn'|'bad'|'head' }, { bold }, { title }.

const MAX_CELL = 32767;

const xml = (s) => String(s)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function colName(i) {
  let s = '';
  for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
}

const LEGACY = {
  ok: { fill: '#A3F7B5', bold: true }, warn: { fill: '#FFC8DD', bold: true }, bad: { fill: '#FFAFCC', bold: true },
  head: { fill: '#17181C', color: '#FFFFFF', bold: true, valign: 'center' },
};
const argb = (hex) => 'FF' + hex.replace('#', '').toUpperCase();

/** Collects fonts/fills/borders/xfs and hands out style ids. */
function styleBook() {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  const borders = ['<border/>'];
  const xfs = ['<xf fontId="0" fillId="0" borderId="0" applyAlignment="1"><alignment vertical="top"/></xf>'];
  const idx = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
  const cache = new Map();
  return {
    id(st) {
      if (!st) return 0;
      const key = JSON.stringify(st);
      if (cache.has(key)) return cache.get(key);
      const font = `<font>${st.bold ? '<b/>' : ''}${st.italic ? '<i/>' : ''}${st.underline ? '<u/>' : ''}<sz val="${st.size || 11}"/>${st.color ? `<color rgb="${argb(st.color)}"/>` : ''}<name val="${st.font || 'Calibri'}"/></font>`;
      const fill = st.fill ? `<fill><patternFill patternType="solid"><fgColor rgb="${argb(st.fill)}"/><bgColor indexed="64"/></patternFill></fill>` : null;
      const b = st.border ? `<color rgb="${argb(st.border === true ? '#E6E2DA' : st.border)}"/>` : '';
      const border = st.border ? `<border><left style="thin">${b}</left><right style="thin">${b}</right><top style="thin">${b}</top><bottom style="thin">${b}</bottom><diagonal/></border>` : null;
      const fId = idx(fonts, font); const flId = fill ? idx(fills, fill) : 0; const bId = border ? idx(borders, border) : 0;
      const al = `<alignment vertical="${st.valign || 'top'}"${st.align ? ` horizontal="${st.align}"` : ''}${st.wrap ? ' wrapText="1"' : ''}${st.indent ? ` indent="${st.indent}"` : ''}/>`;
      const id = idx(xfs, `<xf fontId="${fId}" fillId="${flId}" borderId="${bId}" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${al}</xf>`);
      cache.set(key, id);
      return id;
    },
    xml() {
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`;
    },
  };
}

function resolve(v, col, sheet) {
  let st = null; let link = null;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    st = v.s ? { ...v.s } : null;
    if (v.fill && LEGACY[v.fill]) st = { ...LEGACY[v.fill], ...st };
    if (v.title) st = { size: 16, bold: true, ...st };
    if (v.bold) st = { ...st, bold: true };
    link = v.link || null;
    v = v.v;
  }
  if (col?.wrap) st = { wrap: true, ...st };
  if (sheet.cellStyle) st = { ...sheet.cellStyle, ...st };
  return { v, st, link };
}

function cellXml(v, ref, book, col, sheet) {
  const r = resolve(v, col, sheet);
  const style = book.id(r.st);
  let val = r.v;
  if (val == null || val === '') return style ? `<c r="${ref}" s="${style}"/>` : '';
  if (typeof val === 'number' && Number.isFinite(val)) return `<c r="${ref}" s="${style}"><v>${val}</v></c>`;
  if (typeof val === 'boolean') val = val ? 'Yes' : 'No';
  let s = Array.isArray(val) ? val.join(', ') : String(val);
  if (s.length > MAX_CELL) s = s.slice(0, MAX_CELL - 40) + ' …[truncated: too long for one cell]';
  if (r.link && /^https?:\/\//.test(r.link) && r.link.length < 250 && s.length < 250) {
    const q = (x) => xml(x).replace(/&quot;/g, '""');
    return `<c r="${ref}" t="str" s="${style}"><f>HYPERLINK("${q(r.link)}","${q(s)}")</f><v>${xml(s)}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(s)}</t></is></c>`;
}

function sheetXml(sheet, book) {
  const cols = sheet.columns || [];
  const headStyle = sheet.headerStyle || { ...LEGACY.head, size: 11 };
  const rows = sheet.noHeader ? [...(sheet.rows || [])] : [cols.map((c) => ({ v: c.header, s: headStyle })), ...(sheet.rows || [])];
  const width = Math.max(cols.length, ...rows.map((r) => r.length), 1);
  const heights = { ...(sheet.heights || {}) };
  if (!sheet.noHeader && !heights[1]) heights[1] = 26;
  const body = rows.map((r, ri) => {
    const n = ri + 1;
    const ht = heights[n] ? ` ht="${heights[n]}" customHeight="1"` : '';
    return `<row r="${n}"${ht}>${r.map((v, ci) => cellXml(v, colName(ci) + n, book, cols[ci], sheet)).join('')}</row>`;
  }).join('');
  const colXml = cols.length ? `<cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || 18}" customWidth="1"/>`).join('')}</cols>` : '';
  const frozenRows = sheet.freezeRows ?? (sheet.noHeader ? 0 : 1);
  const pane = frozenRows ? `<pane ySplit="${frozenRows}" topLeftCell="A${frozenRows + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  const view = `<sheetViews><sheetView workbookViewId="0"${sheet.gridlines === false ? ' showGridLines="0"' : ''}${sheet.zoom ? ` zoomScale="${sheet.zoom}"` : ''}>${pane}</sheetView></sheetViews>`;
  const tab = sheet.tab ? `<sheetPr><tabColor rgb="${argb(sheet.tab)}"/></sheetPr>` : '';
  const filter = sheet.filter !== false && !sheet.noHeader && cols.length && rows.length > 1 ? `<autoFilter ref="A1:${colName(width - 1)}${rows.length}"/>` : '';
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${tab}${view}<sheetFormatPr defaultRowHeight="18"/>${colXml}<sheetData>${body}</sheetData>${filter}${merges}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/></worksheet>`;
}

// ---------- tiny ZIP (store, no compression) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

export function zip(files) {
  const enc = new TextEncoder();
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name); const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}


/** Build an .xlsx file; returns a Uint8Array. */
export function buildXlsx(sheets) {
  const book = styleBook();
  const names = sheets.map((s, i) => xml(String(s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)));
  const sheetFiles = sheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s, book) }));
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
    ...sheetFiles,
    { name: 'xl/styles.xml', data: book.xml() }, // after the sheets: they register the styles
  ];
  return zip(files);
}

// ---------- tiny .xlsx reader: just enough to pull URLs out of a workbook ----------
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const out = new Response(new Blob([bytes]).stream().pipeThrough(ds));
  return new Uint8Array(await out.arrayBuffer());
}

/** All text of the shared strings and worksheets in an .xlsx (Uint8Array/ArrayBuffer). */
export async function xlsxText(buf) {
  const b = new Uint8Array(buf);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid .xlsx file');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const parts = [];
  for (let n = 0; n < count; n++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true);
    const comment = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extra + comment;
    if (!/^xl\/(sharedStrings\.xml|worksheets\/sheet\d+\.xml|worksheets\/_rels\/.*\.rels)$/.test(name)) continue;
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = b.subarray(start, start + size);
    const data = method === 8 ? await inflate(raw) : raw;
    parts.push(dec.decode(data));
  }
  return parts.join('\n')
    .replace(/Target="([^"]+)"/g, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");
}
