import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stampSite } from '../../scripts/stamp-site.js';

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'stamp-'));
}

test('css and js move under v/<version>/, index.html points there, version.json written', () => {
  const src = tmp();
  const out = path.join(tmp(), '_site');
  fs.mkdirSync(path.join(src, 'css'));
  fs.mkdirSync(path.join(src, 'js', 'views'), { recursive: true });
  fs.writeFileSync(path.join(src, 'css', 'app.css'), 'body{}');
  fs.writeFileSync(path.join(src, 'js', 'main.js'), "import './views/a.js';");
  fs.writeFileSync(path.join(src, 'js', 'views', 'a.js'), '');
  fs.writeFileSync(path.join(src, 'favicon.svg'), '<svg/>');
  fs.writeFileSync(path.join(src, 'index.html'),
    '<link href="https://fonts.example/x" rel="stylesheet"><link rel="stylesheet" href="css/app.css"><script type="module" src="js/main.js"></script>');
  stampSite(src, out, 'abc1234');
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /href="v\/abc1234\/css\/app\.css"/);
  assert.match(html, /src="v\/abc1234\/js\/main\.js"/);
  assert.match(html, /href="https:\/\/fonts\.example\/x"/);
  assert.ok(fs.existsSync(path.join(out, 'v', 'abc1234', 'js', 'views', 'a.js')));
  assert.ok(fs.existsSync(path.join(out, 'v', 'abc1234', 'css', 'app.css')));
  assert.ok(fs.existsSync(path.join(out, 'favicon.svg')));
  assert.ok(!fs.existsSync(path.join(out, 'js')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(out, 'version.json'), 'utf8')), { version: 'abc1234' });
});

test('refuses an unsafe version and an index.html with nothing to stamp', () => {
  const src = tmp();
  fs.writeFileSync(path.join(src, 'index.html'), '<p>hi</p>');
  assert.throws(() => stampSite(src, path.join(tmp(), 'o'), '../x'), /bad version/);
  assert.throws(() => stampSite(src, path.join(tmp(), 'o'), 'v1'), /nothing to stamp|no css/);
});

test('the real web/ stamps cleanly', () => {
  const out = path.join(tmp(), '_site');
  stampSite('web', out, 'test1');
  const html = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
  assert.match(html, /v\/test1\/js\/main\.js/);
  assert.match(html, /v\/test1\/css\/app\.css/);
});
