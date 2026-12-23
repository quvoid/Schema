import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createJob, getJob, snapshot, overrideType, setPublished, checkWayback, generateFor, resultsCsv, cancelJob } from './lib/jobs.js';
import { PAGE_TYPES, SCHEMA_NOTES } from './lib/schemaTypes.js';
import { loadVocab, vocabStats, validateBlocks, propertiesFor, isKnownType } from './lib/vocab.js';
import { analyzeUrl, validateUrl } from './lib/prefill.js';
import { blocksFromSnippet } from './lib/structured.js';
import { setRenderer } from './lib/jsSchema.js';
import { renderUrl, chromePath } from './lib/render.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'build', 'ui');
const PORT = Number(process.env.PORT || 4317);
const HOST = process.env.HOST || '127.0.0.1';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png', '.woff2': 'font/woff2' };

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'content-type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 10_000_000) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw Object.assign(new Error('Request body too large'), { status: 413 });
    chunks.push(c);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON body'), { status: 400 }); }
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) return send(res, 403, 'Forbidden');
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/api/meta' && req.method === 'GET') {
      return send(res, 200, { pageTypes: PAGE_TYPES, schemaNotes: SCHEMA_NOTES });
    }

    if (pathname === '/api/analyze' && req.method === 'POST') {
      const { url } = await readJson(req);
      return send(res, 200, await analyzeUrl(url));
    }
    if (pathname === '/api/validate' && req.method === 'POST') {
      const { url, code } = await readJson(req);
      if (code != null && String(code).trim()) return send(res, 200, validateBlocks(blocksFromSnippet(code)));
      return send(res, 200, await validateUrl(url));
    }
    if (pathname === '/api/vocab' && req.method === 'GET') {
      const t = searchParams.get('type');
      return send(res, 200, t ? { type: t, known: isKnownType(t), properties: isKnownType(t) ? propertiesFor(t) : [] } : vocabStats());
    }

    if (pathname === '/api/jobs' && req.method === 'POST') {
      const body = await readJson(req);
      const job = await createJob(body);
      return send(res, 201, { id: job.id });
    }

    const m = /^\/api\/jobs\/([\w-]+)(\/[\w-]+)?$/.exec(pathname);
    if (m) {
      const job = getJob(m[1]);
      if (!job) return send(res, 404, { error: 'Scan not found (it may have expired)' });
      const action = m[2] || '';

      if (!action && req.method === 'GET') return send(res, 200, snapshot(job, Number(searchParams.get('since')) || 0));
      if (action === '/cancel' && req.method === 'POST') { cancelJob(job); return send(res, 200, { ok: true }); }
      if (action === '/type' && req.method === 'POST') {
        const { url, pageType } = await readJson(req);
        return send(res, 200, { result: overrideType(job, url, pageType) });
      }
      if (action === '/date' && req.method === 'POST') {
        const { url, date } = await readJson(req);
        return send(res, 200, { result: setPublished(job, url, date) });
      }
      if (action === '/wayback' && req.method === 'POST') {
        const { urls } = await readJson(req);
        return send(res, 200, { results: await checkWayback(job, urls) });
      }
      if (action === '/generate' && req.method === 'POST') {
        const { urls, details } = await readJson(req);
        return send(res, 200, { items: await generateFor(job, urls, { details }) });
      }
      if (action === '/export' && req.method === 'GET') {
        const name = `schema-audit-${(job.discovery?.origin || 'urls').replace(/^https?:\/\//, '').replace(/[^\w.-]+/g, '_')}.csv`;
        return send(res, 200, resultsCsv(job), { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}"` });
      }
      return send(res, 405, { error: 'Method not allowed' });
    }

    if (pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
    if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
    return serveStatic(req, res, pathname);
  } catch (e) {
    return send(res, e.status || 400, { error: e.message });
  }
});

// Open JavaScript-built pages in local Chrome. Only when the server is private to this
// machine: a rendered page's own scripts could otherwise reach the server's network.
if (/^(127\.|localhost$|::1$)/.test(HOST) || process.env.RENDER_JS === '1') {
  if (chromePath()) setRenderer(renderUrl);
  else console.log('  Chrome not found: schema added by JavaScript may be missed (set CHROME_PATH).');
}

// If the port is taken (e.g. another dev server), try the next few.
let port = PORT;
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT && port < PORT + 20) {
    console.log(`Port ${port} is in use, trying ${port + 1}…`);
    server.listen(++port, HOST);
  } else {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT=<free port>.` : e);
    process.exit(1);
  }
});
server.on('listening', () => console.log(`\n  Bulk Schema running at  http://${HOST}:${port}\n`));
loadVocab()
  .then((s) => console.log(`  schema.org vocabulary: ${s.classes} types, ${s.properties} properties`))
  .catch((e) => console.error(`  Vocabulary not loaded (${e.message}); falling back to basic rules.`))
  .finally(() => server.listen(port, HOST));
