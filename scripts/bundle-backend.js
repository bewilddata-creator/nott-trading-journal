import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(root, 'backend');

export function bundleBackend() {
  return fs
    .readdirSync(backendDir)
    .filter((f) => f.endsWith('.gs'))
    .sort()
    .map((f) => `// ---- ${f} ----\n${fs.readFileSync(path.join(backendDir, f), 'utf8')}`)
    .join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = path.join(root, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'Code.gs'), bundleBackend());
  fs.copyFileSync(path.join(backendDir, 'appsscript.json'), path.join(dist, 'appsscript.json'));
  console.log('Wrote dist/Code.gs and dist/appsscript.json');
}
