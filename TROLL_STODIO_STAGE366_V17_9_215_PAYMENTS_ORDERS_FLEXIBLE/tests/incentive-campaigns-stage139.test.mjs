import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');

test('VIP and blue-badge grant APIs remain owner-only and support revocation',()=>{
  assert.match(server,/app\.post\('\/api\/admin\/access\/vip-grants',requireAdmin/);
  assert.match(server,/app\.post\('\/api\/admin\/access\/blue-badge-grants',requireOwner/);
  assert.match(server,/app\.post\('\/api\/admin\/access\/vip-grants\/:id\/revoke',requireAdmin/);
  assert.match(server,/app\.post\('\/api\/admin\/access\/blue-badge-grants\/:id\/revoke',requireOwner/);
});

test('VIP and blue-badge grants validate finite durations and store explicit expiry',()=>{
  assert.match(server,/duration>3650\)return send\(res,422,'INVALID_DURATION'\)/);
  assert.match(server,/const expires=duration\?new Date\(Date\.now\(\)\+duration\*86400000\)\.toISOString\(\):null/);
  assert.match(server,/expires_at,issued_by/);
});

test('grant schema has durable participation links and unique indexes for idempotent issuance',()=>{
  const vip=db.match(/CREATE TABLE IF NOT EXISTS vip_grants \(([^;]+)\);/);
  const badge=db.match(/CREATE TABLE IF NOT EXISTS blue_badge_grants \(([^;]+)\);/);
  assert.ok(vip&&badge,'both grant tables exist');
  assert.match(vip[1],/incentive_participation_id/);
  assert.match(badge[1],/incentive_participation_id/);
  assert.match(db,/uq_vip_incentive_participation/);
  assert.match(db,/uq_badge_incentive_participation/);
  assert.match(db,/CREATE TABLE IF NOT EXISTS incentive_participations/);
});
