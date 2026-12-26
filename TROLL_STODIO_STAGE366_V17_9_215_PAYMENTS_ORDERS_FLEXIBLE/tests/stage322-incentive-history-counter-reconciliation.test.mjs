import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');

test('account deletion decrements participant counters before deleting participation rows',()=>{
 const start=server.indexOf("app.delete('/api/auth/account'");
 const end=server.indexOf("app.post('/api/auth/forgot'",start);
 const route=server.slice(start,end);
 const participantUpdate=route.indexOf('UPDATE incentive_plans SET participant_count=');
 const rewardUpdate=route.indexOf('UPDATE incentive_plans SET reward_count=');
 const deleteParticipations=route.indexOf('DELETE FROM incentive_participations WHERE user_id=?');
 assert.ok(participantUpdate>=0&&rewardUpdate>participantUpdate&&deleteParticipations>rewardUpdate);
 assert.match(route,/participant_count-\(SELECT COUNT\(\*\) FROM incentive_participations/);
});

test('account deletion releases every reserved reward slot because all reward records for that account are deleted',()=>{
 const start=server.indexOf("app.delete('/api/auth/account'");
 const end=server.indexOf("app.post('/api/auth/forgot'",start);
 const route=server.slice(start,end);
 assert.match(route,/reward_count-\(SELECT COUNT\(\*\) FROM incentive_participations[\s\S]*?p\.reward_slot_reserved_at IS NOT NULL/);
 assert.match(route,/WHERE user_id=\? AND reward_slot_reserved_at IS NOT NULL/);
});

test('archived and rejected plans expire open participations and release unused approved reward slots',()=>{
 const start=server.indexOf('async function runIncentiveAutomation');
 const end=server.indexOf("app.get('/api/vip-plans'",start);
 const code=server.slice(start,end);
 assert.match(code,/i\.status IN \('archived','rejected'\) OR \(i\.ends_at IS NOT NULL AND i\.ends_at<=CURRENT_TIMESTAMP\)/);
 assert.match(code,/reward_slot_reserved_at=CASE WHEN reward_status='approved' THEN NULL ELSE reward_slot_reserved_at END/);
 assert.match(code,/row\.reward_status==='approved'&&row\.reward_slot_reserved_at/);
 assert.match(code,/releaseIncentiveRewardSlotTx\(tx,row\.plan_id\)/);
 assert.match(code,/eventType:'expired'/);
});

test('owner participation API returns full event history and reward grant ledger for all statuses',()=>{
 const start=server.indexOf("app.get('/api/admin/access/incentive-participations',requireAdmin");
 const end=server.indexOf("app.patch('/api/admin/access/incentive-participations/:id'",start);
 const route=server.slice(start,end);
 assert.match(route,/FROM incentive_reward_events e LEFT JOIN users u ON u\.id=e\.actor_id/);
 assert.match(route,/FROM incentive_reward_grants WHERE participation_id IN/);
 assert.match(route,/event_history:eventMap\.get\(row\.id\)\|\|\[\]/);
 assert.match(route,/reward_grants:grantMap\.get\(row\.id\)\|\|\[\]/);
});

test('owner participant table displays reward ledger and full event history',()=>{
 assert.match(owner,/Reward \/ grant ledger/);
 assert.match(owner,/Full history/);
 assert.match(owner,/x\.reward_grants\|\|\[\]/);
 assert.match(owner,/x\.event_history\?\.length/);
});

test('user account continues to display event history for each participation',()=>{
 assert.match(account,/profile\/incentive-reward-events/);
 assert.match(account,/Full event history/);
});
