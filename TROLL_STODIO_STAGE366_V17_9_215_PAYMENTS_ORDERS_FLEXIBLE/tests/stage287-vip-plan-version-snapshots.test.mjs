import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/030_vip_plan_versions_and_grant_snapshots.sql',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');

test('VIP plans are versioned and configuration edits increment version while status-only edits do not',()=>{
 assert.match(server,/INSERT INTO vip_plans \(id,name,description,default_duration_days,price_amount,reward_request_mode,reward_issuance_mode,permissions_json,created_by,version\) VALUES \(\?,\?,\?,\?,\?,\?,\?,\?,\?,1\)/);
 assert.match(server,/let configurationChanged=false/);
 assert.match(server,/if\(configurationChanged\)\{updates\.push\('version=version\+1'\)/);
});
test('free and paid VIP purchases preserve checkout-time plan version and entitlement snapshots',()=>{
 assert.match(server,/plan_version:Number\(plan\.version\|\|1\)/);
 assert.match(server,/plan_snapshot_json\) VALUES \(\?,\?,\?,\?,'free','active'/);
 assert.match(server,/plan_snapshot_json\) VALUES \(\?,\?,\?,\?,'purchase','active'/);
 assert.match(server,/vipPurchaseSnapshot\.plan_snapshot_json/);
});
test('owner/admin direct VIP grants and incentive VIP grants save plan snapshots',()=>{
 assert.match(server,/planSnapshot=planId\?JSON\.stringify\(\{snapshot_version:1,plan_version:Number\(plan\.version\|\|1\)/);
 assert.match(server,/buildIncentiveVipGrantSnapshot\(tx,row,vipPlan\.id\)/);
 assert.match(server,/buildIncentiveVipGrantSnapshot\(tx,row,vipPlanId\)/);
});
test('profile and management APIs use historical VIP plan names and snapshots',()=>{
 assert.match(server,/row\.plan_snapshot=parseJsonObject\(row\.plan_snapshot_json,\{\}\)/);
 assert.match(server,/row\.plan_name=row\.plan_snapshot\.plan_name\|\|row\.plan_name/);
});
test('runtime schemas and migration add VIP plan version and grant snapshot with legacy backfill',()=>{
 assert.match(db,/vip_plans ADD COLUMN version/);
 assert.match(db,/vip_grants ADD COLUMN plan_snapshot_json/);
 assert.match(db,/UPDATE vip_grants.*plan_snapshot_json/s);
 assert.match(migration,/vip_plans ADD COLUMN version/);
 assert.match(migration,/vip_grants ADD COLUMN plan_snapshot_json/);
 assert.match(migration,/UPDATE vip_grants/);
});
test('owner and account interfaces expose VIP snapshot version and captured permissions',()=>{
 assert.match(owner,/Snapshot v/);
 assert.match(owner,/g\.plan_snapshot\?\.permissions/);
 assert.match(account,/v\.plan_snapshot\?\.permissions/);
});
