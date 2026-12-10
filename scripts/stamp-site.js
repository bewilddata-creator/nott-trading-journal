// Builds the published site from web/ so every deploy gets fresh file URLs.
// css/ and js/ move under v/<version>/, index.html points there, and version.json names the
// version so an open app can notice a newer deploy. The source in web/ stays build-free.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function stampSite(srcDir, outDir, version) {
  if (!/^[A-Za-z0-9._-]+$/.test(version)) throw new Error(`bad version: ${version}`);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const vdir = path.join(outDir, 'v', version);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const from = path.join(srcDir, entry.name);
    if (entry.name === 'index.html') continue;
    const versioned = entry.isDirectory() && (entry.name === 'css' || entry.name === 'js');
    fs.cpSync(from, path.join(versioned ? vdir : outDir, entry.name), { recursive: true });
  }
  const html = fs.readFileSync(path.join(srcDir, 'index.html'), 'utf8');
  const stamped = html
    .replace(/href="css\//g, `href="v/${version}/css/`)
    .replace(/src="js\//g, `src="v/${version}/js/`);
  if (stamped === html) throw new Error('index.html has no css/ or js/ references to stamp');
  fs.writeFileSync(path.join(outDir, 'index.html'), stamped);
  fs.writeFileSync(path.join(outDir, 'version.json'), JSON.stringify({ version }) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src = 'web', out = '_site', version] = process.argv.slice(2);
  if (!version) throw new Error('usage: node scripts/stamp-site.js <src> <out> <version>');
  stampSite(src, out, version);
  console.log(`Stamped ${src} -> ${out} as ${version}`);
}
