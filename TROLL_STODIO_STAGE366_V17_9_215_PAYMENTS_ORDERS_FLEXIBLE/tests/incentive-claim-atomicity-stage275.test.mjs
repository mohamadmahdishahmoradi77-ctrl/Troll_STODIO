import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = source.indexOf('async function finalizeIncentiveRewardTx(');
const end = source.indexOf("app.post('/api/incentive-participations/:id/request-reward'", start);
assert.ok(start >= 0 && end > start, 'finalizeIncentiveRewardTx must exist before incentive routes');
const finalize = source.slice(start, end);

test('reward claim compare-and-set happens before any VIP or badge grant insert', () => {
  const cas = finalize.indexOf("UPDATE incentive_participations SET status='completed'");
  const vipGrant = finalize.indexOf('INSERT INTO vip_grants');
  const badgeGrant = finalize.indexOf('INSERT INTO blue_badge_grants');
  const ledgerInsert = finalize.indexOf('INSERT INTO incentive_reward_grants');
  assert.ok(cas >= 0, 'participation compare-and-set must exist');
  for (const [label, position] of [['VIP grant', vipGrant], ['blue badge grant', badgeGrant], ['reward ledger', ledgerInsert]]) {
    if (position >= 0) assert.ok(cas < position, `${label} must be written only after the participation state transition succeeds`);
  }
  const conflictGuard = finalize.indexOf('if(!Number(update?.affectedRows??update?.changes??update?.rowCount??0)){if(reserveSlot)await releaseIncentiveRewardSlotTx(tx,row.plan_id);return {conflict:true};}');
  assert.ok(conflictGuard > cas, 'a losing concurrent claim must release any newly reserved reward slot and exit before grant creation');
  assert.ok(conflictGuard < Math.min(...[vipGrant, badgeGrant, ledgerInsert].filter(x => x >= 0)), 'conflict guard must precede all grant writes');
});

test('claim finalization keeps the grant ledger idempotent for an already-approved reward row', () => {
  assert.match(finalize, /ON CONFLICT\(participation_id,reward_kind\) DO NOTHING/);
  assert.match(finalize, /UPDATE incentive_reward_grants SET grant_id=\?,status=\?,detail_json=\?,updated_at=CURRENT_TIMESTAMP WHERE participation_id=\? AND reward_kind=\?/);
});
