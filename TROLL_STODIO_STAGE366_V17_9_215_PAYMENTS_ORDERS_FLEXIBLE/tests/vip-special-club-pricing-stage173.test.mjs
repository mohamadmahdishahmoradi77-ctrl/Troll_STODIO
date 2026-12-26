import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('homepage omits Special Club, VIP and incentive promotions while their dedicated pages remain available', () => {
  const html = read('../index.html');
  assert.doesNotMatch(html, /id="specialClub"/);
  assert.doesNotMatch(html, /id="homeVipPlans"/);
  assert.doesNotMatch(html, /id="homeIncentives"/);
  assert.doesNotMatch(html, /باشگاه ویژه/);
  assert.match(html, /id="page-vip" data-page-name="vip"/);
  assert.match(html, /id="page-incentive-plans" data-page-name="incentive-plans"/);
  assert.match(html, /gtLoadVipPlans\(\)/);
});

test('VIP plan pricing is stored in runtime schemas and has an additive migration', () => {
  const db = read('../db.js');
  const migration = read('../migrations/017_vip_plan_pricing.sql');
  assert.match(db, /vip_plans[^\n]*price_amount BIGINT NOT NULL DEFAULT 0/);
  assert.match(db, /ALTER TABLE vip_plans ADD COLUMN price_amount BIGINT NOT NULL DEFAULT 0/);
  assert.match(db, /table_info\(vip_plans\)[\s\S]*price_amount/);
  assert.match(migration, /ALTER TABLE vip_plans ADD COLUMN price_amount BIGINT NOT NULL DEFAULT 0/);
});

test('public VIP list returns active plans and owner-only creation validates and saves price', () => {
  const server = read('../server.js');
  assert.match(server, /app\.get\('\/api\/vip-plans',[\s\S]*?WHERE status='active'/);
  assert.match(server, /app\.post\('\/api\/admin\/access\/vip-plans',requireAdmin/);
  assert.match(server, /Number\.isSafeInteger\(price\)/);
  assert.match(server, /INSERT INTO vip_plans \(id,name,description,default_duration_days,price_amount,reward_request_mode,reward_issuance_mode,permissions_json,created_by,version\)/);
});

test('owner panel lets the owner set a price and displays it with VIP plans', () => {
  const html = read('../owner.html');
  assert.match(html, /id="vipPrice"/);
  assert.match(html, /price_amount:Number\(\$\('#vipPrice'\)\.value\|\|0\)/);
  assert.match(html, /Price \(toman\)/);
});
