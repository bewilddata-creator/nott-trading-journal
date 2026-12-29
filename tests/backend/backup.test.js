import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBackend } from './harness.js';

const FOLDER = 'Trading Journal backups';
const DAY = 24 * 3600 * 1000;
// 01:00 Bangkok on 23 Dec 2026: still the 22nd in UTC, and still the 22nd's trading day.
const NOW = Date.UTC(2026, 11, 22, 18, 0, 0);

function setup(opts = {}) {
  return loadBackend({ now: NOW, sheetName: 'Journal', ...opts });
}
const live = (folder) => folder.files.filter((f) => !f.trashed).map((f) => f.name);

test('nightlyBackup creates the folder when missing and copies the Sheet into it', () => {
  const b = setup();
  b.ctx.nightlyBackup();
  assert.deepEqual(b.drive.folders.map((f) => f.name), [FOLDER]);
  assert.deepEqual(live(b.drive.folders[0]), ['Journal backup 2026-12-23']);
  assert.equal(b.drive.folders[0].files[0].sourceId, 'active-sheet-id');
});

test('nightlyBackup reuses an existing folder', () => {
  const b = setup({ folders: [{ name: FOLDER }] });
  b.ctx.nightlyBackup();
  assert.equal(b.drive.folders.length, 1);
  assert.deepEqual(live(b.drive.folders[0]), ['Journal backup 2026-12-23']);
});

test('nightlyBackup does not copy into a folder that is in the trash', () => {
  const b = setup({ folders: [{ name: FOLDER, trashed: true }] });
  b.ctx.nightlyBackup();
  assert.equal(b.drive.folders.length, 2);
  assert.deepEqual(live(b.drive.folders[0]), []);
  assert.deepEqual(live(b.drive.folders[1]), ['Journal backup 2026-12-23']);
});

test('nightlyBackup trashes backups created more than 30 days ago and keeps the rest', () => {
  const b = setup({ folders: [{ name: FOLDER, files: [
    { name: 'Journal backup 2026-11-21', created: NOW - 31 * DAY },
    { name: 'Journal backup 2026-11-22', created: NOW - 30 * DAY - 1000 },
    { name: 'Journal backup 2026-11-23', created: NOW - 30 * DAY },
    { name: 'Journal backup 2026-12-22', created: NOW - DAY }
  ] }] });
  b.ctx.nightlyBackup();
  assert.deepEqual(live(b.drive.folders[0]),
    ['Journal backup 2026-11-23', 'Journal backup 2026-12-22', 'Journal backup 2026-12-23']);
});

test('nightlyBackup never trashes old files that are not backups of this Sheet', () => {
  const names = ['notes.txt', 'Journal', 'Other backup 2026-01-01', 'Copy of Journal backup 2026-01-01',
    'Journal backup before import', 'Journal backup 2026-08-10 KEEP'];
  const b = setup({ folders: [
    { name: FOLDER, files: names.map((name) => ({ name, created: NOW - 90 * DAY })) },
    { name: 'Elsewhere', files: [{ name: 'Journal backup 2026-01-01', created: NOW - 90 * DAY }] }
  ] });
  b.ctx.nightlyBackup();
  assert.deepEqual(live(b.drive.folders[0]), [...names, 'Journal backup 2026-12-23']);
  assert.deepEqual(live(b.drive.folders[1]), ['Journal backup 2026-01-01']);
});

test('nightlyBackup trashes nothing when the copy fails', () => {
  const b = setup({ folders: [{ name: FOLDER, files: [
    { name: 'Journal backup 2026-01-01', created: NOW - 90 * DAY }
  ] }] });
  b.ctx.DriveApp.getFileById = () => ({ makeCopy: () => { throw new Error('Drive is full'); } });
  assert.throws(() => b.ctx.nightlyBackup(), /Drive is full/);
  assert.deepEqual(live(b.drive.folders[0]), ['Journal backup 2026-01-01']);
});

test('nightlyBackup needs no UI', () => {
  const b = setup();
  b.ctx.SpreadsheetApp.getUi = () => { throw new Error('Cannot call SpreadsheetApp.getUi() from this context.'); };
  b.ctx.nightlyBackup();
  assert.deepEqual(b.toasts, []);
});

test('installBackupTrigger twice leaves one daily 03:00 Bangkok trigger, and toasts', () => {
  const b = setup({ triggers: ['somethingElse'] });
  b.ctx.installBackupTrigger();
  b.ctx.installBackupTrigger();
  const mine = b.scriptApp.triggers.filter((t) => t.handler === 'nightlyBackup');
  assert.equal(mine.length, 1);
  assert.equal(mine[0].everyDays, 1);
  assert.equal(mine[0].atHour, 3);
  assert.equal(mine[0].nearMinute, 0);
  assert.equal(mine[0].timezone, 'Asia/Bangkok');
  assert.equal(b.scriptApp.triggers.filter((t) => t.handler === 'somethingElse').length, 1);
  assert.deepEqual(b.toasts, [
    ['Nightly backup is on.', 'Trading Journal'],
    ['Nightly backup is on.', 'Trading Journal']
  ]);
});
