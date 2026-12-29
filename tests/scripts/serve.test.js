import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, PHONE_STUB } from '../../scripts/serve.js';

let server;
let port;

before(async () => {
  server = await startServer({ port: 0 });
  port = server.address().port;
});

after(() => new Promise((resolve) => server.close(resolve)));

function getRaw(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'GET' }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }));
    });
    req.on('error', reject);
    req.end();
  });
}

// Raw request: the path is sent exactly as given, so '..' is not normalised away by a client.
function get(urlPath, atPort = port) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: atPort, path: urlPath, method: 'GET' }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves web/index.html as html without the offline stub', async () => {
  const r = await get('/web/index.html');
  assert.equal(r.status, 200);
  assert.match(r.type, /^text\/html/);
  assert.match(r.body, /<div id="app"><\/div>/);
  assert.ok(!r.body.includes(PHONE_STUB));
});

test('serves js and css with their content types', async () => {
  const js = await get('/web/js/main.js');
  assert.equal(js.status, 200);
  assert.match(js.type, /^text\/javascript/);
  const css = await get('/web/css/app.css');
  assert.equal(css.status, 200);
  assert.match(css.type, /^text\/css/);
  const json = await get('/package.json');
  assert.match(json.type, /^application\/json/);
});

test('a directory serves its index.html', async () => {
  const r = await get('/web/');
  assert.equal(r.status, 200);
  assert.match(r.type, /^text\/html/);
});

test('?phone=1 injects the offline fetch stub as the first child of head', async () => {
  const r = await get('/web/index.html?phone=1');
  assert.equal(r.status, 200);
  assert.equal(PHONE_STUB, "<script>window.fetch = () => Promise.reject(new TypeError('offline'));</script>");
  assert.match(r.body, /<head>\s*<script>window\.fetch = \(\) => Promise\.reject\(new TypeError\('offline'\)\);<\/script>\s*<meta charset/);
  const dir = await get('/web/?phone=1');
  assert.ok(dir.body.includes(PHONE_STUB));
});

test('other query strings and other files get no stub', async () => {
  assert.ok(!(await get('/web/index.html?phone=0')).body.includes(PHONE_STUB));
  assert.ok(!(await get('/web/js/main.js?phone=1')).body.includes(PHONE_STUB));
});

test('404 for a missing file and for paths that climb out of the root', async () => {
  assert.equal((await get('/web/nope.js')).status, 404);
  assert.equal((await get('/../package.json')).status, 404);
  assert.equal((await get('/web/../../package.json')).status, 404);
  assert.equal((await get('/web/%2e%2e/%2e%2e/package.json')).status, 404);
  assert.equal((await get('/web/..%2f..%2fpackage.json')).status, 404);
});

test('404 for hidden files and folders (dot-names such as .claude or .git)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-'));
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude', 'settings.local.json'), '{}');
  fs.writeFileSync(path.join(root, '.secret.json'), '{}');
  fs.writeFileSync(path.join(root, 'ok.json'), '{}');
  const hidden = await startServer({ port: 0, root });
  const at = (p) => get(p, hidden.address().port);
  try {
    assert.equal((await at('/ok.json')).status, 200);
    assert.equal((await at('/.claude/settings.local.json')).status, 404);
    assert.equal((await at('/%2eclaude/settings.local.json')).status, 404);
    assert.equal((await at('/.secret.json')).status, 404);
  } finally {
    await new Promise((resolve) => hidden.close(resolve));
  }
});

test('404 for anything under docs/ (any case)', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-'));
  fs.mkdirSync(path.join(root, 'Docs'));
  fs.writeFileSync(path.join(root, 'Docs', 'notes.html'), '<p>private</p>');
  fs.writeFileSync(path.join(root, 'Docs', 'x.html'), '<p>private</p>');
  const s = await startServer({ port: 0, root });
  const at = (p) => get(p, s.address().port);
  try {
    assert.equal((await at('/Docs/notes.html')).status, 404);
    assert.equal((await at('/docs/notes.html')).status, 404);
    assert.equal((await at('/DOCS/notes.html')).status, 404);
    assert.equal((await at('/%44ocs/notes.html')).status, 404);
    assert.equal((await at('/Docs/')).status, 404);
    // Long s: macOS file names treat 'ſ' as 's'.
    assert.equal((await at('/Doc%C5%BF/x.html')).status, 404);
  } finally {
    await new Promise((resolve) => s.close(resolve));
  }
});

test('a directory without a trailing slash redirects (301) to the slash form', async () => {
  const r = await getRaw('/web');
  assert.equal(r.status, 301);
  assert.equal(r.location, '/web/');
  const q = await getRaw('/tools/phone-check?only=sheet');
  assert.equal(q.status, 301);
  assert.equal(q.location, '/tools/phone-check/?only=sheet');
});
