import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const owner=read('owner.html'),admin=read('admin.html'),server=read('server.js');

test('owner VIP plan editor is a structured form, not a sequence of prompts',()=>{
 assert.match(owner,/id="vipPlanEditorPanel"/);
 assert.match(owner,/function openVipPlanEditor\(plan\)/);
 assert.match(owner,/data-vip-edit-scope/);
 assert.match(owner,/vipEditDurationMode/);
 assert.match(owner,/Save plan changes/);
 assert.doesNotMatch(owner,/prompt\('VIP plan name/);
});

test('owner VIP plan creation supports all-items and selected-ID scopes with validation',()=>{
 assert.match(owner,/data-vip-scope=/);
 assert.match(owner,/data-vip-ids=/);
 assert.match(owner,/Choose specific item IDs/);
 assert.match(owner,/vipDurationMode/);
 assert.match(owner,/Time-limited/);
});

test('admin workspace exposes VIP tab to managers and grant-only admins',()=>{
 assert.match(admin,/\['games','packs','news','tutorials','tickets','ownerReports','incentives','vip','clubOrders'\]/);
 assert.match(admin,/canManage\)plans=rows\(await api\('\/admin\/access\/vip-plans'\)\);else if\(canGrant\)plans=rows\(await api\('\/vip-plans'\)\)/);
});

test('admin VIP create and edit use structured permission scopes and explicit duration type',()=>{
 assert.match(admin,/function vipPermissionsMarkup/);
 assert.match(admin,/function collectVipPermissions/);
 assert.match(admin,/function openAdminVipEditor/);
 assert.match(admin,/adminVipDurationMode/);
 assert.match(admin,/adminVipEditDurationMode/);
 assert.doesNotMatch(admin,/prompt\('VIP plan name/);
 assert.doesNotMatch(admin,/prompt\('Plan name:',p\.name/);
});

test('owner and admin grant tables expose source, lifecycle and linked order history',()=>{
 for(const source of [owner,admin]){
  assert.match(source,/purchase_order_id/);
  assert.match(source,/g\.source\|\|'owner'/);
  assert.match(source,/g\.starts_at/);
  assert.match(source,/g\.expires_at/);
 }
});

test('VIP grant, expiry and revoke lifecycle notify affected users',()=>{
 assert.match(server,/دسترسی VIP منقضی شد/);
 assert.match(server,/دسترسی VIP فعال شد/);
 assert.match(server,/دسترسی VIP لغو شد/);
 assert.match(server,/notifyRubikaUser\(grant\.user_id/);
});

test('account and owner order tables distinguish VIP purchases from pack orders',()=>{
 const account=read('account.html');
 assert.match(account,/<th>Type<\/th>/);
 assert.match(account,/\['pack','vip'\]\.includes\(o\.item_type\|\|'pack'\)/);
 assert.match(account,/pending=String\(o\.status\|\|''\)\.toLowerCase\(\)==='pending'/);
 assert.match(owner,/table\(\['Order','Customer','Type','Item','Amount','Status','Update'\]/);
});
