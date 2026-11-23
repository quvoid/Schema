// Builds the extension and zips it for the Chrome Web Store (dist/schema-studio-<version>.zip).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-extension.mjs')], { stdio: 'inherit' });
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'manifest.json'), 'utf8'));
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist', `schema-studio-${version}.zip`);
fs.rmSync(out, { force: true });
execFileSync('zip', ['-r', '-q', '-X', out, '.', '-x', '__*', '-x', '*.DS_Store'], { cwd: path.join(root, 'extension'), stdio: 'inherit' });
console.log(`Packaged ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
