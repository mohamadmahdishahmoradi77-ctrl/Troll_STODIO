import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
const read = name => fs.readFileSync(new URL('../'+name, import.meta.url), 'utf8');

test('general incentive schema is separate from blue-badge verification', () => {
  const db = read('db.js');
  assert.match(db, /CREATE TABLE IF NOT EXISTS incentive_plans/);
  assert.match(db, /CREATE TABLE IF NOT EXISTS incentive_participations/);
  assert.match(db, /UNIQUE\(plan_id,user_id\)/);
  assert.match(read('migrations/012_general_incentive_campaigns.sql'), /CREATE TABLE IF NOT EXISTS incentive_plans/);
});

test('admin plan submission is protected by a dedicated permission', () => {
  const server = read('server.js');
  assert.match(server, /incentive:submit/);
  assert.match(server, /app\.post\('\/api\/admin\/incentive-plans',requireAdmin/);
  assert.match(server, /req\.user\.role==='owner'\?\(req\.body\?\.publish===true\?'active':'draft'\):'pending_approval'/);
  assert.match(server, /app\.patch\('\/api\/admin\/access\/incentive-plans\/:id',requireAdmin/);
});

test('participation is authenticated and reward delivery is separately tracked', () => {
  const server = read('server.js');
  assert.match(server, /app\.post\('\/api\/incentive-plans\/:id\/join',requireAuth/);
  assert.match(server, /app\.post\('\/api\/incentive-participations\/:id\/complete',requireAuth/);
  assert.match(server, /reward_status='pending_delivery'/);
  assert.match(server, /MARK_INCENTIVE_REWARD_DELIVERED/);
});

test('all four HTML pages expose the intended campaign surface', () => {
  assert.doesNotMatch(read('index.html'), /id="homeIncentives"/);
  assert.match(read('index.html'), /id="page-incentive-plans"/);
  assert.match(read('account.html'), /data-account-tab="incentives"/);
  assert.match(read('admin.html'), /data-admin-tab="incentives"/);
  assert.match(read('owner.html'), /id="section-incentives"/);
});
