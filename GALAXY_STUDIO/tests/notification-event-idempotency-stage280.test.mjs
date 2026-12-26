import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),db=read('db.js'),migration=read('migrations/027_notification_event_idempotency.sql');

test('notification event keys are persisted with a unique index in all runtime schemas',()=>{
 assert.match(db,/event_key VARCHAR\(191\) NULL/);
 assert.match(db,/ALTER TABLE notifications ADD COLUMN IF NOT EXISTS event_key/);
 assert.match(db,/CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_event_key/);
 assert.match(db,/CREATE UNIQUE INDEX uq_notifications_event_key/);
 assert.match(migration,/information_schema\.COLUMNS/);
 assert.match(migration,/information_schema\.STATISTICS/);
 assert.match(migration,/CREATE UNIQUE INDEX uq_notifications_event_key/);
});

test('queueNotification checks user preferences and inserts a deterministic idempotency key in the caller transaction',()=>{
 const helper=server.slice(server.indexOf('async function queueNotification('),server.indexOf('async function notify('));
 assert.match(helper,/tx\.get\(`SELECT COALESCE\(\$\{setting\},1\) enabled FROM user_settings/);
 assert.match(helper,/crypto\.createHash\('sha256'\)/);
 assert.match(helper,/INSERT INTO notifications \(id,user_id,type,title,body,event_key\)/);
 assert.match(helper,/ON CONFLICT\(event_key\) DO NOTHING/);
});

test('reviewer notifications are queued only for owners and admins with the explicit review permission',()=>{
 const helper=server.slice(server.indexOf('async function queueIncentiveReviewers('),server.indexOf('async function notifyAll('));
 assert.match(helper,/role='owner'/);
 assert.match(helper,/role='admin'/);
 assert.match(helper,/INCENTIVE_REVIEW_PERMISSION/);
 assert.match(helper,/eventKey}:owner:/);
 assert.match(helper,/eventKey}:admin:/);
});

test('verified payment and VIP purchase grant share one transaction with the in-app notification',()=>{
 const start=server.indexOf("app.get('/api/payments/zarinpal/callback'");
 const end=server.indexOf("app.get('/api/",start+30);
 const callback=server.slice(start,end);
 assert.match(callback,/UPDATE orders SET status='paid',vip_checkout_key=NULL/);
 assert.match(callback,/if\(changed===1&&order\.user_id\)\{[\s\S]*?queueNotification\(tx/);
 assert.match(callback,/order:cancelled:/);
 assert.match(callback,/order:verify-failed:/);
 assert.match(callback,/eventKey:`order:paid:\$\{order\.id\}`/);
 assert.doesNotMatch(callback,/await notify\(order\.user_id, 'order', 'پرداخت موفق'/);
});

test('VIP free activation, direct grant, revoke and expiry queue notifications transactionally',()=>{
 assert.match(server,/eventKey:`vip:free-activation:\$\{id\}`/);
 assert.match(server,/eventKey:`vip:owner-grant:\$\{id\}`/);
 assert.match(server,/eventKey:`vip:revoke:\$\{id\}`/);
 assert.match(server,/eventKey:`vip:expiry:\$\{row\.id\}`/);
});

test('incentive join, completion, request, review, claim and auto-issue notifications use event keys',()=>{
 for(const key of ['incentive:join:','incentive:completion:','incentive:event:','incentive:claim:','incentive:auto-issued:','incentive:auto-review:'])assert.ok(server.includes(key),`missing event key ${key}`);
 assert.match(server,/queueNotification\(tx,\{userId:req\.user\.id,type:'incentive'/);
 assert.match(server,/queueNotification\(tx,\{userId:row\.user_id,type:'incentive'/);
 assert.match(server,/SELECT id FROM incentive_reward_events WHERE participation_id=\? AND event_type='grant_failed' LIMIT 1/);
});

test('participation snapshots capture referenced VIP plan permissions and duration, and rewards prefer the snapshot',()=>{
 const start=server.indexOf('async function buildIncentiveConfigSnapshot(');
 const end=server.indexOf('async function resolveIncentiveVipEntitlement(',start);
 const builder=server.slice(start,end);
 assert.match(builder,/default_duration_days,price_amount,permissions_json,status,version,reward_request_mode,reward_issuance_mode FROM vip_plans/);
 assert.match(builder,/reward_entitlement:rewardEntitlement/);
 assert.match(builder,/permissions:normalizeVipPermissions\(vipPlan\.permissions_json\)/);
 const resolver=server.slice(end,server.indexOf('async function resolveIncentiveBadgeEntitlement(',end));
 assert.ok(resolver.indexOf('saved?.kind===\'vip\'')<resolver.indexOf('FROM vip_plans'));
 assert.match(resolver,/default_duration_days:saved\.default_duration_days/);
 assert.match(server,/if\(days===null&&vipPlan\.default_duration_days!==null\)days=Number\(vipPlan\.default_duration_days\)/);
});

test('notification API does not expose internal event keys',()=>{
 const start=server.indexOf("app.get('/api/notifications'");
 const end=server.indexOf("app.patch('/api/notifications",start);
 const route=server.slice(start,end);
 assert.match(route,/SELECT id,user_id,type,title,body,read_at,created_at FROM notifications/);
 assert.doesNotMatch(route,/SELECT \* FROM notifications/);
 assert.doesNotMatch(route,/event_key/);
});
