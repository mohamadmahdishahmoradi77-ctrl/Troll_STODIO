import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const routeStart = server.indexOf("app.post('/api/admin/backups/:id/restore'");
const routeEnd = server.indexOf('\n\nconst paymentStarter', routeStart);
const route = server.slice(routeStart, routeEnd);

test('combined restore validates archive identity and full database table set before staging', () => {
  const bundleRead = route.indexOf('readBackupBundle(fs.readFileSync(backupFile))');
  const idCheck = route.indexOf('bundle.manifest.backup_id!==b.id');
  const validation = route.indexOf('validateBackupPayload(data,BACKUP_TABLES');
  const staging = route.indexOf('prepareUploadRestoreStage(');
  assert.ok(bundleRead >= 0 && idCheck > bundleRead && validation > idCheck && staging > validation);
});

test('combined restore stages assets and creates a safety backup before swapping live uploads', () => {
  const staging = route.indexOf('prepareUploadRestoreStage(');
  const safety = route.indexOf('createBackupSnapshot(req.user.id)');
  const swap = route.indexOf('swapUploadRestoreStage(stagedAssets)');
  const transaction = route.indexOf('await db.transaction(async tx=>');
  assert.ok(staging >= 0 && safety > staging && swap > safety && transaction > swap);
});

test('database commit marker is inserted inside the same transaction after restored rows', () => {
  const marker = route.indexOf('__gametroll_restore_commit__');
  const transaction = route.indexOf('await db.transaction(async tx=>');
  const commitMarker = route.indexOf('ON CONFLICT(`key`) DO UPDATE SET value=excluded.value', transaction);
  assert.ok(transaction >= 0 && marker > transaction && commitMarker > transaction);
});

test('restore failure rolls uploads back and successful restore finalizes with journal retained until marker removal', () => {
  assert.match(route, /rollbackUploadRestore\(restoreInfo\)/);
  assert.match(route, /finalizeUploadRestore\(restoreInfo,\{keepJournal:true\}\)/);
  assert.match(route, /clearUploadRestoreJournal\(restoreInfo\)/);
  assert.match(route, /DELETE FROM site_settings WHERE `key`=\?/);
});

test('startup recovery runs before the HTTP listener accepts traffic', () => {
  const recovery = server.indexOf('await recoverPendingUploadRestores(');
  const listener = server.indexOf('const server=app.listen');
  assert.ok(recovery >= 0 && listener > recovery);
});

test('MySQL adapter converts the restore commit marker upsert into duplicate-key syntax', async () => {
  const { normalizeMysqlSql } = await import('../mysql-sql.js');
  const sql = normalizeMysqlSql('INSERT INTO site_settings (`key`,value) VALUES (?,?) ON CONFLICT(`key`) DO UPDATE SET value=excluded.value');
  assert.match(sql, /ON DUPLICATE KEY UPDATE value=VALUES\(value\)/);
});


test('restore route acquires a cross-process lock and always releases it in finally', () => {
  const lock = route.indexOf('acquireRestoreLock(BACKUP_DIR,b.id)');
  const release = route.indexOf('restoreLock?.release()');
  assert.ok(lock >= 0 && release > lock);
  assert.match(route, /finally\{try\{restoreLock\?\.release\(\)\}/);
});

test('backup snapshot normalizes MySQL Date and BIGINT driver values before JSON validation', () => {
  assert.match(server, /serializeBackupRows\(await tx\.all/);
  const db = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
  assert.match(db, /supportBigNumbers:true,bigNumberStrings:false/);
});
