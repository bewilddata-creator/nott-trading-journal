// Local static server for the repo root: `npm run serve`, then open http://localhost:8000/web/.
// /web/index.html?phone=1 gets an offline fetch stub, so the phone check never reaches a backend.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

export const PHONE_STUB = "<script>window.fetch = () => Promise.reject(new TypeError('offline'));</script>";

// The stub goes in as the first child of <head>, before any other script can run.
export function injectPhoneStub(html) {
  return html.replace(/<head>/i, (m) => `${m}\n  ${PHONE_STUB}`);
}

// The file a URL path names inside root, or null when it is malformed, hidden, under docs/ or climbs out of root.
function resolvePath(root, urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  // No '..' and no hidden names (.git, .claude, .env…): only the site's own files are served.
  if (decoded.includes('\0') || decoded.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  // Docs/ holds private source files; it is never served.
  if (decoded.split(/[\\/]/).filter(Boolean)[0]?.toLowerCase() === 'docs') return null;
  const file = path.join(root, decoded);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

function notFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

export function createServer(root = ROOT) {
  return http.createServer(async (req, res) => {
    // The raw path, not URL's: URL would quietly normalise '/../x' to '/x'.
    const [rawPath, query = ''] = req.url.split('?');
    const phone = new URLSearchParams(query).get('phone') === '1';
    let file = resolvePath(root, rawPath);
    if (!file) return notFound(res);
    try {
      if ((await fs.stat(file)).isDirectory()) {
        // Without the slash, the page's relative links would resolve against the parent folder.
        if (!rawPath.endsWith('/')) {
          res.writeHead(301, { Location: `${rawPath}/${query ? `?${query}` : ''}` });
          return res.end();
        }
        file = path.join(file, 'index.html');
      }
      const type = TYPES[path.extname(file).toLowerCase()];
      if (!type) return notFound(res);
      let body = await fs.readFile(file);
      if (file === path.join(root, 'web', 'index.html') && phone) {
        body = injectPhoneStub(body.toString('utf8'));
      }
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      res.end(body);
    } catch {
      notFound(res);
    }
  });
}

// Resolves once listening; port 0 picks a free port (see server.address().port).
export function startServer({ port = 8000, host = '127.0.0.1', root = ROOT } = {}) {
  const server = createServer(root);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await startServer({ host: 'localhost' });
  console.log(`Serving ${ROOT} at http://localhost:${server.address().port}/web/`);
}
