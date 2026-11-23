// Node wrapper: loads (and caches) the schema.org vocabulary for vocabCore.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchUrl } from './http.js';
import { initVocab } from './vocabCore.js';

export * from './vocabCore.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'schemaorg-current-https.jsonld');
const SOURCE = 'https://schema.org/version/latest/schemaorg-current-https.jsonld';

export async function loadVocab() {
  let text;
  try { text = await fs.readFile(FILE, 'utf8'); } catch {
    console.log('  Downloading schema.org vocabulary…');
    const res = await fetchUrl(SOURCE, { maxBytes: 20_000_000, accept: 'application/ld+json,application/json' });
    if (!res.ok) throw new Error(`Could not download schema.org vocabulary (HTTP ${res.status})`);
    text = res.text;
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, text);
  }
  return initVocab(JSON.parse(text));
}
