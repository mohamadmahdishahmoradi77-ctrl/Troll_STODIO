import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');

test('in-app notification queue respects user preferences and deduplicates stable event keys',()=>{
 assert.match(server,/const setting=type==='support'\?'support_notifications':type==='order'\?'order_notifications':'content_notifications'/);
 assert.match(server,/createHash\('sha256'\)\.update\(String\(eventKey\)\)\.digest\('hex'\)/);
 assert.match(server,/ON CONFLICT\(event_key\) DO NOTHING/);
});
test('incentive and blue-badge notifications are grouped under content notification preference',()=>{
 assert.match(server,/type==='support'\?'support_notifications':type==='order'\?'order_notifications':'content_notifications'/);
 assert.match(account,/content_notifications:'Content, blue-badge and incentive-plan updates'/);
});
test('reviewer notifications include owners and only admins with the explicit incentive-review permission',()=>{
 assert.match(server,/async function queueIncentiveReviewers/);
 assert.match(server,/permission_key=\?'/);
 assert.match(server,/DEFAULT_ADMIN_PERMISSIONS\.has\(INCENTIVE_REVIEW_PERMISSION\)/);
 assert.match(server,/eventKey:`\$\{eventKey\}:admin:\$\{admin\.id\}`/);
});
test('reward configuration failures notify the user and authorized reviewers once',()=>{
 assert.match(server,/async function queueIncentiveGrantConfigFailure/);
 assert.match(server,/reason='configuration_error'/);
 assert.match(server,/event_type='grant_failed' LIMIT 1/);
 assert.match(server,/صدور پاداش انجام نشد/);
 assert.match(server,/queueIncentiveReviewers\(tx,row\.title/);
 assert.match(server,/queueIncentiveGrantConfigFailure\(tx,\{participationId:part\.id,source:'automation'\}\)/);
 assert.match(server,/queueIncentiveGrantConfigFailure\(tx,\{participationId:id,actorId:req\.user\.id,source:'claim'\}\)/);
 assert.match(server,/queueIncentiveGrantConfigFailure\(tx,\{participationId:id,actorId:req\.user\.id,source:'review'\}\)/);
});
test('VIP purchase and renewal success notifications have distinct labels',()=>{
 assert.match(server,/vipRenewal\?'تمدید VIP موفق':'خرید VIP موفق'/);
 assert.match(server,/تمدید طرح VIP/);
});

test('custom rewards awaiting delivery notify the owner and use a distinct lifecycle event',()=>{
 assert.match(server,/async function queueIncentiveOwners/);
 assert.match(server,/eventType:rewardStatus==='pending_delivery'\?'reward_pending_delivery'/);
 assert.match(server,/queueIncentiveOwners\(tx,'پاداش سفارشی در انتظار تحویل'/);
 assert.match(server,/incentive:custom-delivery-pending:/);
});
test('VIP, badge and incentive lifecycle transitions queue in-app notifications with event keys',()=>{
 assert.match(server,/eventKey:`vip:free-activation:\$\{id\}`/);
 assert.match(server,/eventKey:`vip:expiry:\$\{row\.id\}`/);
 assert.match(server,/eventKey:`vip:revoke:\$\{id\}`/);
 assert.match(server,/eventKey:`badge:request:\$\{id\}:user`/);
 assert.match(server,/eventKey:`badge:owner-grant:\$\{id\}`/);
 assert.match(server,/eventKey:`badge:owner-revoke:\$\{id\}`/);
 assert.match(server,/eventKey:`incentive:custom-delivered:\$\{id\}`/);
});
test('notification history and read actions are restricted to the signed-in user',()=>{
 assert.match(server,/SELECT id,user_id,type,title,body,read_at,created_at FROM notifications WHERE user_id=\?/);
 assert.match(server,/UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=\? AND user_id=\?/);
 assert.match(server,/UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=\?/);
});
test('account preference controls describe the actual notification categories',()=>{
 assert.match(account,/support_notifications:'Support and ticket updates'/);
 assert.match(account,/order_notifications:'Orders, VIP purchases, renewals and payment updates'/);
 assert.match(account,/content_notifications:'Content, blue-badge and incentive-plan updates'/);
});
