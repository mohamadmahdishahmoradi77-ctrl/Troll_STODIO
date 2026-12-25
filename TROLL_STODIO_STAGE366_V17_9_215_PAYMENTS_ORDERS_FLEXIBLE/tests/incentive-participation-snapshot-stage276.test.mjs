import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const db = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
const migration = fs.readFileSync(new URL('../migrations/025_incentive_participation_config_snapshots.sql', import.meta.url), 'utf8');

test('manual and automatic enrollment persist a versioned plan configuration snapshot', () => {
  assert.match(server, /async function buildIncentiveConfigSnapshot\(plan,executor=db\)/);
  assert.match(server, /configSnapshot=await buildIncentiveConfigSnapshot\(plan,tx\)/);
  assert.match(server, /config_snapshot_json\) VALUES/);
  assert.match(server, /snapshot_version:2/);
  assert.match(server, /reward_entitlement:rewardEntitlement/);
  assert.match(server, /resolveIncentiveVipEntitlement/);
  for (const field of ['start_mode','verification_mode','request_mode','issuance_mode','reward_type','reward_description','criteria','starts_at','ends_at']) {
    assert.ok(server.includes(`${field}:`), `snapshot must retain ${field}`);
  }
});

test('existing participants receive a best-effort migration snapshot without overwriting saved snapshots', () => {
  assert.match(migration, /ADD COLUMN config_snapshot_json TEXT NULL/);
  assert.match(migration, /WHERE p\.config_snapshot_json IS NULL/);
  assert.match(migration, /snapshot_version/);
  assert.match(db, /config_snapshot_json TEXT NULL/);
  assert.match(db, /UPDATE incentive_participations p JOIN incentive_plans i/);
  assert.match(db, /ADD COLUMN IF NOT EXISTS config_snapshot_json TEXT NULL/);
  assert.match(db, /json_build_object\('snapshot_version'/);
  assert.match(db, /json_object\('snapshot_version'/);
});

test('account participation API uses the captured criteria and plan labels when a snapshot exists', () => {
  const route = server.slice(server.indexOf("app.get('/api/profile/incentive-participations'"), server.indexOf("app.get('/api/profile/incentive-reward-events'"));
  assert.match(route, /p\.config_snapshot_json/);
  assert.match(route, /parseJsonObject\(configSnapshot\.criteria,criteria\)/);
  assert.match(route, /row\.title=configSnapshot\.title\|\|row\.title/);
  assert.match(route, /config_snapshot:configSnapshot/);
});
