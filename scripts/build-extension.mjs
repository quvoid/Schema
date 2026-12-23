// Builds the Chrome extension into ./extension:
// - builds the React UI (ui/) with Vite and copies its assets + fonts
// - copies the pure lib modules (+ the browser fetch layer as lib/http.js)
// - writes app.html (full app) and panel.html (side panel)
// - writes a compact schema.org vocabulary
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ext = path.join(root, 'extension');
const LIB = ['html.js', 'schemaTypes.js', 'vocabCore.js', 'structured.js', 'extract.js', 'classify.js', 'generate.js',
  'analyze.js', 'embedded.js', 'dates.js', 'jobs.js', 'sitemap.js', 'robots.js', 'review.js', 'jsSchema.js', 'settle.js', 'wayback.js'];

// ---------- UI bundle
await build({ configFile: path.join(root, 'vite.config.js'), logLevel: 'warn' });
const ui = path.join(root, 'build', 'ui');
for (const d of ['assets', 'fonts']) {
  await fs.rm(path.join(ext, d), { recursive: true, force: true });
  await fs.cp(path.join(ui, d), path.join(ext, d), { recursive: true });
}
// Files from the old plain-JS UI that the React bundle replaces.
for (const f of ['tools.js', 'app.js', 'styles.css', 'xlsx.js', 'report.js', 'ui.js']) await fs.rm(path.join(ext, f), { force: true });

// ---------- lib
await fs.mkdir(path.join(ext, 'lib'), { recursive: true });
for (const f of LIB) await fs.copyFile(path.join(root, 'lib', f), path.join(ext, 'lib', f));
await fs.copyFile(path.join(root, 'lib', 'http.browser.js'), path.join(ext, 'lib', 'http.js'));

// ---------- pages
const page = (mode, entry) => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Schema Studio</title>
  <link rel="icon" href="icons/icon32.png">
  <link rel="preload" href="fonts/bricolage-grotesque-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="assets/index.css">
</head>
<body data-mode="${mode}">
  <div id="root"></div>
  <script src="${entry}" type="module"></script>
</body>
</html>
`;
await fs.writeFile(path.join(ext, 'app.html'), page('app', 'app-entry.js'));
await fs.writeFile(path.join(ext, 'panel.html'), page('panel', 'panel.js'));

// ---------- vocabulary
const src = JSON.parse(await fs.readFile(path.join(root, 'data', 'schemaorg-current-https.jsonld'), 'utf8'));
const keep = ['@id', '@type', 'rdfs:subClassOf', 'schema:domainIncludes', 'schema:rangeIncludes', 'schema:supersededBy'];
const graph = src['@graph'].filter((n) => String(n['@id']).startsWith('schema:'))
  .map((n) => Object.fromEntries(keep.filter((k) => k in n).map((k) => [k, n[k]])));
await fs.writeFile(path.join(ext, 'vocab.json'), JSON.stringify({ '@graph': graph }));
const manifest = JSON.parse(await fs.readFile(path.join(ext, 'manifest.json'), 'utf8'));
console.log(`Extension v${manifest.version} built in ${ext} (${graph.length} vocabulary terms)`);
