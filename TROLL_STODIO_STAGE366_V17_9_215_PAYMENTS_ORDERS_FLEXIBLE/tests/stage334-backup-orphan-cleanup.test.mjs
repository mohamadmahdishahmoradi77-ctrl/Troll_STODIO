import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanupOrphanBackupFiles } from '../backup-maintenance.js';
import { readFile } from 'node:fs/promises';

const oldName = 'backup-2026-10-30T10-00-00-000Z.json';
const recentName = 'backup-2026-10-31T19-50-00-000Z.json';
const oldZipName = 'backup-2026-10-30T11-00-00-000Z.zip';

test('cleanup removes only unregistered backup files older than the one-hour grace period', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-cleanup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const oldFile = path.join(root, oldName);
  const recentFile = path.join(root, recentName);
  const registeredFile = path.join(root, 'backup-2026-10-29T10-00-00-000Z.json');
  const oldZipFile = path.join(root, oldZipName);
  const unrelatedFile = path.join(root, 'notes.txt');
  for (const file of [oldFile, recentFile, registeredFile, oldZipFile, unrelatedFile]) fs.writeFileSync(file, '{}');
  const now = Date.parse('2026-10-31T20:00:00Z');
  const oldTime = new Date(now - 2 * 60 * 60 * 1000);
  const recentTime = new Date(now - 10 * 60 * 1000);
  fs.utimesSync(oldFile, oldTime, oldTime);
  fs.utimesSync(recentFile, recentTime, recentTime);
  fs.utimesSync(registeredFile, oldTime, oldTime);
  fs.utimesSync(oldZipFile, oldTime, oldTime);

  const result = cleanupOrphanBackupFiles(root, [{ filename: path.basename(registeredFile) }], { now });
  assert.deepEqual(result, { scanned: 3, removed: 2, skipped: 1 });
  assert.equal(fs.existsSync(oldFile), false);
  assert.equal(fs.existsSync(recentFile), true);
  assert.equal(fs.existsSync(registeredFile), true);
  assert.equal(fs.existsSync(oldZipFile), false);
  assert.equal(fs.existsSync(unrelatedFile), true);
});

test('cleanup ignores symbolic links and never follows them to external files', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-cleanup-link-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outside = path.join(root, 'outside.json');
  const link = path.join(root, oldName);
  fs.writeFileSync(outside, 'keep');
  try { fs.symlinkSync(outside, link); } catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return;
    throw error;
  }
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000);
  fs.utimesSync(outside, old, old);
  const result = cleanupOrphanBackupFiles(root, [], { now: Date.now() });
  assert.equal(result.removed, 0);
  assert.equal(fs.readFileSync(outside, 'utf8'), 'keep');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
});

test('cleanup handles a missing backup directory without throwing', () => {
  const missing = path.join(os.tmpdir(), `gt-missing-backups-${process.pid}-${Date.now()}`);
  assert.deepEqual(cleanupOrphanBackupFiles(missing), { scanned: 0, removed: 0, skipped: 0 });
});

test('server runs orphan cleanup serially at startup and hourly with a one-hour grace period', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /import \{cleanupOrphanBackupFiles\} from '\.\/backup-maintenance\.js'/);
  assert.match(server, /if\(backupCleanupRunning\)return/);
  assert.match(server, /SELECT filename FROM backups/);
  assert.match(server, /gracePeriodMs:60\*60\*1000/);
  assert.match(server, /setInterval\(runOrphanBackupCleanup,60\*60\*1000\)/);
  assert.match(server, /runOrphanBackupCleanup\(\)\.catch/);
});

test('backup cleanup ignores restore journals, lock files, staging and rollback directories', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-cleanup-restore-state-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const journal = path.join(root, 'restore-journal-2026-10-31T20-00-00-000Z.json');
  const lock = path.join(root, 'restore.lock');
  const stage = path.join(root, '.gametroll-uploads-stage-12345678');
  const rollback = path.join(root, '.gametroll-uploads-rollback-12345678');
  fs.writeFileSync(journal, '{}'); fs.writeFileSync(lock, '{}'); fs.mkdirSync(stage); fs.mkdirSync(rollback);
  const old = new Date(Date.now() - 3 * 60 * 60 * 1000);
  for (const file of [journal, lock]) fs.utimesSync(file, old, old);
  const result = cleanupOrphanBackupFiles(root, [], { now: Date.now() });
  assert.deepEqual(result, { scanned: 0, removed: 0, skipped: 0 });
  assert.equal(fs.existsSync(journal), true); assert.equal(fs.existsSync(lock), true);
  assert.equal(fs.existsSync(stage), true); assert.equal(fs.existsSync(rollback), true);
});

test('cleanup removes stale unregistered temporary backup files but preserves recent and registered backups', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-temp-cleanup-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const staleTemp = path.join(root, 'backup-2026-10-30T10-00-00-000Z.zip.tmp-12345678-abcd');
  const recentTemp = path.join(root, 'backup-2026-10-31T19-50-00-000Z.zip.tmp-12345678-abcd');
  const registered = path.join(root, 'backup-2026-10-29T10-00-00-000Z.zip');
  for (const file of [staleTemp, recentTemp, registered]) fs.writeFileSync(file, 'partial');
  const now = Date.parse('2026-10-31T20:00:00Z');
  const oldTime = new Date(now - 2 * 60 * 60 * 1000);
  const recentTime = new Date(now - 10 * 60 * 1000);
  fs.utimesSync(staleTemp, oldTime, oldTime);
  fs.utimesSync(recentTemp, recentTime, recentTime);
  fs.utimesSync(registered, oldTime, oldTime);
  const result = cleanupOrphanBackupFiles(root, [{ filename: path.basename(registered) }], { now });
  assert.deepEqual(result, { scanned: 2, removed: 1, skipped: 1 });
  assert.equal(fs.existsSync(staleTemp), false);
  assert.equal(fs.existsSync(recentTemp), true);
  assert.equal(fs.existsSync(registered), true);
});
