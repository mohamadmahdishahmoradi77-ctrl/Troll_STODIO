import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const pathModule = fs.readFileSync(new URL('../backup-path.js', import.meta.url), 'utf8');
const cleanupModule = fs.readFileSync(new URL('../backup-maintenance.js', import.meta.url), 'utf8');

const start = server.indexOf('async function createBackupSnapshot');
const end = server.indexOf("app.post('/api/admin/backups'", start);
const helper = server.slice(start, end);

test('production backup snapshots DB tables and media references within one transaction', () => {
  assert.ok(start >= 0 && end > start);
  assert.match(helper, /await db\.transaction\(async tx=>/);
  assert.match(helper, /for\(const t of BACKUP_TABLES\)data\.tables\[t\]=serializeBackupRows\(await tx\.all/);
  assert.match(helper, /collectUploadAssetReferences\(tx\)/);
  assert.match(helper, /buildUploadAssetManifest\(UPLOAD_DIR,references\)/);
  assert.match(helper, /loadManifestAssets\(UPLOAD_DIR,manifest\)/);
  assert.match(helper, /createBackupBundle\(/);
});

test('combined backup enforces size cap before loading every asset into memory', () => {
  assert.match(helper, /manifest\.total_bytes\+estimatedDatabaseBytes>256\*1024\*1024/);
  assert.match(helper, /BACKUP_BUNDLE_SIZE_LIMIT_EXCEEDED/);
});

test('combined backup writes a private temporary file, fsyncs, verifies, and atomically renames', () => {
  assert.match(helper, /fs\.openSync\(tempFile,'wx',0o600\)/);
  assert.match(helper, /fs\.writeFileSync\(fd,bundle\.archive\)/);
  assert.match(helper, /fs\.fsyncSync\(fd\)/);
  assert.match(helper, /readBackupBundle\(onDisk\)/);
  assert.match(helper, /fs\.renameSync\(tempFile,file\)/);
  assert.match(helper, /format:'combined_zip'/);
});

test('failed backup registration removes temp and final files and deletes any partial DB record', () => {
  assert.match(helper, /fs\.unlinkSync\(tempFile\)/);
  assert.match(helper, /fs\.unlinkSync\(file\)/);
  assert.match(helper, /DELETE FROM backups WHERE id=\?/);
});

test('legacy JSON and combined ZIP backups remain confined to the private backup directory', () => {
  assert.match(pathModule, /\\\.\(\?:json\|zip\)\$/);
  assert.match(cleanupModule, /\\\.\(\?:json\|zip\)\$/);
  assert.match(server, /resolveBackupFilePath\(BACKUP_DIR,b\)/);
});

test('combined ZIP restore verifies the bundle and delegates to the journaled filesystem restore path', () => {
  const restoreStart = server.indexOf("app.post('/api/admin/backups/:id/restore'");
  const restoreEnd = server.indexOf('const paymentStarter', restoreStart);
  const route = server.slice(restoreStart, restoreEnd);
  assert.match(route, /readBackupBundle\(fs\.readFileSync\(backupFile\)\)/);
  assert.match(route, /bundle\.manifest\.backup_id!==b\.id/);
  assert.match(route, /prepareUploadRestoreStage\(/);
  assert.match(route, /swapUploadRestoreStage\(stagedAssets\)/);
  assert.match(server, /await recoverPendingUploadRestores\(/);
  assert.doesNotMatch(route, /COMBINED_BACKUP_RESTORE_PENDING/);
});
