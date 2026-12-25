import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('restore creates a complete safety snapshot after validation and before destructive transaction', () => {
  const start = server.indexOf("app.post('/api/admin/backups/:id/restore'");
  const end = server.indexOf("const paymentStarter", start);
  assert.ok(start >= 0 && end > start, 'restore route must exist');
  const route = server.slice(start, end);
  const validation = route.indexOf('validateBackupPayload(data,BACKUP_TABLES');
  const snapshot = route.indexOf('createBackupSnapshot(req.user.id)');
  const transaction = route.indexOf('await db.transaction(async tx=>');
  assert.ok(validation >= 0 && snapshot > validation && transaction > snapshot, 'safety snapshot must be created only after payload validation and before restore transaction');
  assert.match(route, /safety_backup_id:safetyBackup\.id/);
  assert.match(route, /safety_backup:\{id:safetyBackup\.id,filename:safetyBackup\.filename\}/);
});

test('backup snapshot is all-or-nothing and stores files with restrictive permissions', () => {
  const start = server.indexOf('async function createBackupSnapshot');
  const end = server.indexOf("app.post('/api/admin/backups'", start);
  assert.ok(start >= 0 && end > start, 'shared snapshot helper must exist');
  const helper = server.slice(start, end);
  assert.match(helper, /await db\.transaction\(async tx=>\s*\{\s*for\(const t of BACKUP_TABLES\)data\.tables\[t\]=serializeBackupRows\(await tx\.all/);
  assert.match(helper, /fs\.openSync\(tempFile,'wx',0o600\)/);
  assert.match(helper, /fs\.fsyncSync\(fd\)/);
  assert.match(helper, /fs\.renameSync\(tempFile,file\)/);
  assert.match(helper, /createBackupBundle\(/);
  assert.match(helper, /readBackupBundle\(onDisk\)/);
  assert.match(helper, /fs\.chmodSync\(dir,0o700\)/);
  assert.match(helper, /DELETE FROM backups WHERE id=\?/);
});

test('restore relies on the database transaction and does not toggle connection-wide foreign-key checks', () => {
  const start = server.indexOf("app.post('/api/admin/backups/:id/restore'");
  const end = server.indexOf('const paymentStarter', start);
  const route = server.slice(start, end);
  assert.match(route, /await db\.transaction\(async tx=>/);
  assert.doesNotMatch(route, /FOREIGN_KEY_CHECKS/);
});

test('backup table reads are grouped into one database transaction', () => {
  const start = server.indexOf('async function createBackupSnapshot');
  const end = server.indexOf("app.post('/api/admin/backups'", start);
  const helper = server.slice(start, end);
  assert.match(helper, /await db\.transaction\(async tx=>\s*\{\s*for\(const t of BACKUP_TABLES\)data\.tables\[t\]=serializeBackupRows\(await tx\.all/);
  assert.doesNotMatch(helper, /data\.tables\[t\]=await db\.all/);
});
