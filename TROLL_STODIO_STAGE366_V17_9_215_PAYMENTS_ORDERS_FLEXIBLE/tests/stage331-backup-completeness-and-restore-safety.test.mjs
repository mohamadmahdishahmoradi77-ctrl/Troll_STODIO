import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),validation=read('backup-validation.js');
const restoreStart=server.indexOf("app.post('/api/admin/backups/:id/restore'");
const restoreEnd=server.indexOf('const paymentStarter',restoreStart);
const restore=server.slice(restoreStart,restoreEnd);
const backupStart=server.indexOf('const BACKUP_TABLES=');
const backupEnd=server.indexOf(';',backupStart);
const backupTables=server.slice(backupStart,backupEnd);

test('backup validation rejects any missing table unless the restore route explicitly opts it into legacy handling',()=>{
 assert.match(validation,/missingTables = \[\.\.\.allowed\]\.filter/);
 assert.match(validation,/INVALID_BACKUP_MISSING_TABLES/);
 assert.match(restore,/validateBackupPayload\(data,BACKUP_TABLES,\['free_content','pack_ownership','pack_content_entitlements'\]\)/);
});

test('legacy optional free-content table is preserved before the restore transaction',()=>{
 const validateAt=restore.indexOf('validateBackupPayload');
 const preserveAt=restore.indexOf("data.tables.free_content=await db.all('SELECT * FROM free_content')");
 const transactionAt=restore.indexOf('await db.transaction(async tx=>');
 assert.ok(validateAt>=0&&preserveAt>validateAt&&transactionAt>preserveAt);
});

test('legacy ownership and entitlement tables are rebuilt from restored orders and pack links',()=>{
 assert.match(restore,/INSERT INTO pack_ownership .*FROM orders WHERE user_id IS NOT NULL AND item_type='pack' AND status IN \('paid','completed'\) ON CONFLICT DO NOTHING/);
 assert.match(restore,/INSERT INTO pack_content_entitlements .*JOIN pack_games pg ON pg\.pack_id=po\.pack_id WHERE 1=1 ON CONFLICT DO NOTHING/);
 assert.match(restore,/INSERT INTO pack_content_entitlements .*JOIN tutorial_packs tp ON tp\.pack_id=po\.pack_id WHERE 1=1 ON CONFLICT DO NOTHING/);
});

test('backup snapshot contains every runtime MySQL checker table',()=>{
 const checker=read('scripts/check-mysql-schema.mjs');
 const required=checker.match(/const requiredTables = \[([\s\S]*?)\n\];/)?.[1];
 const requiredTables=[...required.matchAll(/'([^']+)'/g)].map(m=>m[1]);
 const backup=[...backupTables.matchAll(/'([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual([...backup].sort(),[...requiredTables].sort());
});

test('restore validates and snapshots current state before any table deletion',()=>{
 const validationAt=restore.indexOf('validateBackupPayload');
 const safetyAt=restore.indexOf('createBackupSnapshot(req.user.id)');
 const deleteAt=restore.indexOf('DELETE FROM ${t}');
 assert.ok(validationAt>=0&&safetyAt>validationAt&&deleteAt>safetyAt);
});

test('backup restore remains owner-only, password-confirmed and path-confined',()=>{
 assert.match(restore,/requireOwner/);
 assert.match(restore,/bcrypt\.compare\(String\(req\.body\.password\),current\.password_hash\)/);
 assert.match(restore,/resolveBackupFilePath\(BACKUP_DIR,b\)/);
 assert.match(restore,/validateBackupPayload/);
});

test('new backup snapshots require the full current table set with no legacy omissions',()=>{
 const start=server.indexOf('async function createBackupSnapshot');
 const end=server.indexOf("app.post('/api/admin/backups'",start);
 const helper=server.slice(start,end);
 assert.match(helper,/validateBackupPayload\(data,BACKUP_TABLES\)/);
 assert.doesNotMatch(helper,/free_content.*pack_ownership.*pack_content_entitlements/);
});
