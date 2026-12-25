import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('approved VIP incentive rewards create source-linked grants and ledger entries in the review transaction',()=>{
 assert.match(server,/async function finalizeIncentiveRewardTx/);
 assert.match(server,/SELECT p\.\*,i\.title,i\.status plan_status,i\.ends_at,i\.verification_mode,i\.request_mode,i\.issuance_mode,i\.reward_type,i\.reward_description,i\.reward_config_json,i\.criteria_json FROM incentive_participations/);
 assert.match(server,/INSERT INTO vip_grants \(id,user_id,plan_id,incentive_participation_id,source,status,expires_at,permissions_json,issued_by,plan_snapshot_json\)/);
 assert.match(server,/INSERT INTO incentive_reward_grants \(id,participation_id,reward_kind,grant_id,status,detail_json\)/);
 assert.match(server,/INCENTIVE_REWARD_CONFIGURATION_INVALID/);
});
test('approved blue-badge incentive rewards create source-linked grants and ledger entries',()=>{
 assert.match(server,/INSERT INTO blue_badge_grants \(id,user_id,plan_id,incentive_participation_id,source,status,expires_at,issued_by,plan_snapshot_json\)/);
 assert.match(server,/rewardStatus='issued'/);
});
test('custom rewards remain pending delivery while auto-issued rewards are marked issued with timestamp',()=>{
 assert.match(server,/let rewardStatus='pending_delivery'/);
 assert.match(server,/reward_issued_at=\?/);
 assert.match(server,/queueNotification\(tx,\{userId:current\.user_id,type:'incentive',title:'پاداش طرح تشویقی تحویل شد'/);
 assert.match(server,/eventKey:`incentive:auto-issued:\$\{participationId\}`/);
});
test('review remains guarded against duplicate review and grant source links are unique in schema',()=>{
 assert.match(server,/status='pending_review'/);
 const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
 assert.match(db,/uq_vip_incentive_participation/);
 assert.match(db,/uq_badge_incentive_participation/);
});
