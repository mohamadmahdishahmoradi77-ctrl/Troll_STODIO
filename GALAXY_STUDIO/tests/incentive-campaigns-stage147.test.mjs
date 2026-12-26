import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('account deletion removes incentive ledger rows before deleting participation rows',()=>{
 const route=server.slice(server.indexOf("app.delete('/api/auth/account'"),server.indexOf("app.post('/api/auth/forgot'"));
 const ledger=route.indexOf('DELETE FROM incentive_reward_grants WHERE participation_id IN (SELECT id FROM incentive_participations WHERE user_id=?)');
 const participation=route.indexOf('DELETE FROM incentive_participations WHERE user_id=?');
 const user=route.indexOf('DELETE FROM users WHERE id=?');
 assert.ok(ledger>=0&&participation>ledger&&user>participation,'incentive ledger and participation rows must be cleaned before deleting the user');
});
test('full backups include the incentive reward ledger table',()=>{
 const match=server.match(/const BACKUP_TABLES=\[([^\]]+)\]/);
 assert.ok(match,'backup table list must exist');
 assert.match(match[1],/'incentive_reward_grants'/);
});
test('backup restore uses the same complete table allowlist including incentive ledger',()=>{
 assert.match(server,/validateBackupPayload\(data,BACKUP_TABLES\)/);
 assert.match(server,/for\(const t of BACKUP_TABLES\)\{if\(t==='backups'\|\|!Object\.prototype\.hasOwnProperty\.call\(data\.tables,t\)\)continue/);
});
