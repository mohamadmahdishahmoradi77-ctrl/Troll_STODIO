import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('VIP grant revocation and incentive ledger update share one transaction',()=>{
 assert.match(server,/app\.post\('\/api\/admin\/access\/vip-grants\/:id\/revoke'.*db\.transaction\(async tx=>/);
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,'vip',id,'revoked',req\.user\.id\)/);
 assert.match(server,/VIP_GRANT_REVOKE_FAILED/);
});
test('blue-badge grant revocation and incentive ledger update share one transaction',()=>{
 const route=server.slice(server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke'"),server.indexOf("app.get('/api/admin/access/blue-badge-requests'"));
 assert.match(route,/db\.transaction\(async tx=>/);
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,'blue_badge',id,'revoked',req\.user\.id\)/);
 assert.match(server,/BLUE_BADGE_GRANT_REVOKE_FAILED/);
});
test('ledger lifecycle changes retain prior ledger status and record actor/time',()=>{
 assert.match(server,/detail\.grant_lifecycle=\{\.\.\.lifecycle,status:nextStatus,changed_at:at,changed_by:actorUserId\|\|null,previous_ledger_status:ledger\.status\}/);
 assert.match(server,/UPDATE incentive_reward_grants SET status=\?,detail_json=\?,updated_at=CURRENT_TIMESTAMP WHERE id=\?/);
});
test('expiry transitions update grant and ledger within the same transaction',()=>{
 assert.match(server,/const changed=await db\.transaction\(async tx=>\{const updated=await tx\.run\(`UPDATE \$\{table\} SET status='expired'/);
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,rewardKind,row\.id,'expired',null,new Date\(now\)\.toISOString\(\)\)/);
});
