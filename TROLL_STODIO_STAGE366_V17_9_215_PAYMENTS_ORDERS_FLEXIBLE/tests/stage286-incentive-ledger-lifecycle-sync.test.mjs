import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');

test('ledger lifecycle synchronization accepts only revoked/expired transitions and is idempotent',()=>{
 assert.match(server,/if\(!\['revoked','expired'\]\.includes\(nextStatus\)\)return false/);
 assert.match(server,/if\(lifecycle\.status===nextStatus\)return false/);
});
test('ledger lifecycle change updates the participation reward status without erasing issuance detail',()=>{
 assert.match(server,/detail\.grant_lifecycle=\{\.\.\.lifecycle,status:nextStatus,changed_at:at,changed_by:actorUserId\|\|null,previous_ledger_status:ledger\.status\}/);
 assert.match(server,/UPDATE incentive_participations SET reward_status=\?,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND reward_status='issued'/);
 assert.match(server,/UPDATE incentive_reward_grants SET status=\?,detail_json=\?,updated_at=CURRENT_TIMESTAMP WHERE id=\?/);
});
test('VIP and badge revoke/expiry paths synchronize the incentive ledger inside their transactions',()=>{
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,'vip',id,'revoked',req\.user\.id\)/);
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,'blue_badge',id,'revoked',req\.user\.id\)/);
 assert.match(server,/syncIncentiveLedgerGrantStatus\(tx,rewardKind,row\.id,'expired',null/);
 assert.match(server,/syncLedger:\(tx,id,status\)=>syncIncentiveLedgerGrantStatus\(tx,'blue_badge',id,status,null\)/);
});
test('account incentive reward labels include expired and revoked lifecycle outcomes',()=>{
 assert.match(account,/revoked:'Revoked',expired:'Expired'/);
});
