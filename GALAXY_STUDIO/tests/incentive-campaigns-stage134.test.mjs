import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('manual incentive review uses a conditional state transition',()=>{
  assert.match(server,/UPDATE incentive_participations SET status='approved_ready_to_claim'[\s\S]*?WHERE id=\? AND status='pending_review'/);
  assert.match(server,/PARTICIPATION_ALREADY_REVIEWED/);
  assert.match(server,/finalizeIncentiveRewardTx\(tx,id,req\.user\.id,'pending_review'\)/);
});
test('incentive reward delivery remains a separate conditional transition',()=>{
  assert.match(server,/WHERE id=\? AND reward_status='pending_delivery'/);
  assert.match(server,/REWARD_NOT_PENDING_DELIVERY/);
  assert.match(server,/REWARD_DELIVERY_FAILED/);
});
test('incentive admin submission remains protected by the dedicated permission',()=>{
  assert.match(server,/incentive:submit/);
  assert.match(server,/app\.post\('\/api\/admin\/incentive-plans',requireAdmin/);
  assert.match(server,/app\.patch\('\/api\/admin\/access\/incentive-participations\/:id',requireOwner/);
});
