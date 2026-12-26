import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readStorageStats, assertStorageCapacity } from '../backup-storage.js';

test('storage stats report non-negative total and available bytes for a real temporary directory', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-storage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stats = readStorageStats(root);
  assert.ok(stats.total_bytes > 0);
  assert.ok(stats.available_bytes >= 0);
  assert.ok(stats.free_bytes >= stats.available_bytes);
});

test('capacity guard allows a request within free space and returns exact reserve metadata', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-storage-ok-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const result = assertStorageCapacity(root, { requiredBytes: 0, reserveBytes: 0 });
  assert.equal(result.required_bytes, 0);
  assert.equal(result.reserve_bytes, 0);
});

test('capacity guard fails before writes when requested bytes exceed available space', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-storage-full-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.throws(() => assertStorageCapacity(root, { requiredBytes: Number.MAX_SAFE_INTEGER, reserveBytes: 0 }), error => error.code === 'ENOSPC' && error.message === 'INSUFFICIENT_BACKUP_STORAGE');
});

test('capacity guard rejects invalid byte limits and unavailable filesystems', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-storage-invalid-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.throws(() => assertStorageCapacity(root, { requiredBytes: -1 }), /INVALID_REQUIRED_STORAGE_BYTES/);
  assert.throws(() => assertStorageCapacity(root, { reserveBytes: 1.5 }), /INVALID_STORAGE_RESERVE_BYTES/);
  assert.throws(() => readStorageStats(path.join(root, 'missing')), /BACKUP_STORAGE_CHECK_UNAVAILABLE/);
});

test('backup creation and restore use storage preflight before writes', async () => {
  const server = await fs.promises.readFile(new URL('../server.js', import.meta.url), 'utf8');
  const start = server.indexOf('async function createBackupSnapshot');
  const end = server.indexOf("app.post('/api/admin/backups'", start);
  const backup = server.slice(start, end);
  assert.match(backup, /assertStorageCapacity\(dir,\{requiredBytes:manifest\.total_bytes\+estimatedDatabaseBytes,reserveBytes:BACKUP_MIN_FREE_BYTES\}\)/);
  const restoreStart = server.indexOf("app.post('/api/admin/backups/:id/restore'");
  const restoreEnd = server.indexOf('const paymentStarter', restoreStart);
  const restore = server.slice(restoreStart, restoreEnd);
  assert.match(restore, /assertStorageCapacity\(path\.dirname\(UPLOAD_DIR\),\{requiredBytes:bundle\.manifest\.total_asset_bytes,reserveBytes:BACKUP_MIN_FREE_BYTES\}\)/);
});
