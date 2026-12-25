import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const reward = server.slice(server.indexOf('async function issueAutomaticIncentiveReward'), server.indexOf('async function runIncentiveAutomation'));
const automation = server.slice(server.indexOf('async function runIncentiveAutomation'), server.indexOf("app.get('/api/incentive-plans'"));
const join = server.slice(server.indexOf("app.post('/api/incentive-plans/:id/join'"), server.indexOf("app.post('/api/incentive-participations/:id/complete'"));

test('automatic incentive reward completion and grant creation share one transaction', () => {
  assert.match(reward, /return db\.transaction\(async tx =>/);
  assert.match(reward, /UPDATE incentive_participations SET status='completed',reward_status=\?/);
  assert.match(reward, /INSERT INTO incentive_reward_grants/);
});

test('automatic VIP rewards create linked grants with configured duration and permission snapshot', () => {
  assert.match(reward, /INSERT INTO vip_grants .*incentive_participation_id,source,status,expires_at,permissions_json,issued_by/);
  assert.match(reward, /resolveIncentiveVipEntitlement\(tx,row,cfg\)/);
  assert.match(server, /reward_entitlement:rewardEntitlement/);
  assert.match(reward, /rewardKind = 'vip'/);
});

test('automatic blue-badge rewards create linked grants with configured duration', () => {
  assert.match(reward, /INSERT INTO blue_badge_grants .*incentive_participation_id,source,status,expires_at,issued_by/);
  assert.match(reward, /rewardKind = 'blue_badge'/);
});

test('custom rewards remain pending delivery and are represented in the idempotent ledger', () => {
  assert.match(reward, /let rewardStatus = 'pending_delivery', rewardKind = 'custom'/);
  assert.match(reward, /ON CONFLICT\(participation_id,reward_kind\) DO NOTHING/);
});

test('automatic campaign scheduler uses transactional issuance and reports issued rewards', () => {
  assert.match(automation, /issueAutomaticIncentiveReward\(part\.id/);
  assert.match(automation, /configurationErrors\+\+/);
  assert.match(automation, /issued\+\+/);
});

test('joining an already-qualified automatic campaign routes through the same transactional reward issuer', () => {
  assert.match(join, /criteriaAlreadyMet=plan\.verification_mode==='automatic'&&await evaluateIncentivePlan/);
  assert.match(join, /issueAutomaticIncentiveReward\(id/);
});


test('completion is claimed before any VIP, badge, or ledger grant write to prevent concurrent duplicate grants', () => {
  const claim = reward.indexOf("UPDATE incentive_participations SET status='completed'");
  const vip = reward.indexOf('INSERT INTO vip_grants');
  const badge = reward.indexOf('INSERT INTO blue_badge_grants');
  const ledger = reward.indexOf('INSERT INTO incentive_reward_grants');
  assert.ok(claim >= 0, 'conditional completion claim exists');
  assert.ok(vip > claim, 'VIP grant follows successful conditional claim');
  assert.ok(badge > claim, 'blue badge grant follows successful conditional claim');
  assert.ok(ledger > claim, 'ledger follows successful conditional claim');
  const skip = reward.indexOf('return { skipped: true };', claim);
  assert.ok(skip > claim && skip < vip, 'a failed conditional claim exits before grants');
});
