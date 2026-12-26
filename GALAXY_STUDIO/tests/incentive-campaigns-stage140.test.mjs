import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/013_incentive_reward_grant_ledger.sql',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('runtime schema and migration define the same reward idempotency ledger',()=>{
  for(const source of [db,migration]){
    assert.match(source,/CREATE TABLE IF NOT EXISTS incentive_reward_grants/);
    assert.match(source,/participation_id VARCHAR\(191\) NOT NULL/);
    assert.match(source,/reward_kind VARCHAR\(40\) NOT NULL/);
    assert.match(source,/UNIQUE\(participation_id,reward_kind\)/);
    assert.match(source,/status VARCHAR\(30\) NOT NULL DEFAULT 'pending'/);
  }
});

test('reward ledger foundation does not silently enable automatic VIP or blue-badge grants',()=>{
  assert.match(migration,/does NOT issue VIP or blue-badge grants/i);
  assert.match(server,/INSERT INTO incentive_reward_grants/);
  assert.match(server,/incentive_participation_id/);
  assert.match(server,/app\.post\('\/api\/admin\/access\/vip-grants',requireAdmin/);
  assert.match(server,/app\.post\('\/api\/admin\/access\/blue-badge-grants',requireOwner/);
});
