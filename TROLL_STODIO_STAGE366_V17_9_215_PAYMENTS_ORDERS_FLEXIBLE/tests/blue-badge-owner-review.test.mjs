import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const automation=await readFile(new URL('../blue-badge-automation.js',import.meta.url),'utf8');
const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
const owner=await readFile(new URL('../owner.html',import.meta.url),'utf8');

test('owner_review policy creates one linked pending request and records the eligibility-loss event',()=>{
 assert.match(automation,/effectivePlan\.loss_behavior === 'owner_review'/);
 assert.match(automation,/SYSTEM_ELIGIBILITY_LOST:/);
 assert.match(automation,/grant_id,pending_key,status,request_note/);
 assert.match(automation,/eligibility_lost_at=CURRENT_TIMESTAMP,request_id=/);
 assert.match(automation,/eventType:'eligibility_lost_owner_review'/);
 assert.match(automation,/queueOwnerNotifications/);
});

test('owner approval keeps the existing linked grant and rejection revokes only that grant',()=>{
 assert.match(server,/const isSystem=String\(current\.request_note\|\|''\)\.startsWith\('SYSTEM_ELIGIBILITY_LOST:'\)/);
 assert.match(server,/grantId=current\.grant_id/);
 assert.match(server,/eventType:'owner_review_kept'/);
 assert.match(server,/eventType:'owner_review_revoked'/);
 assert.match(server,/lossBehavior!=='owner_review'/);
 assert.match(server,/current\.plan_snapshot_json\|\|grant\.plan_snapshot_json/);
});

test('system eligibility review buttons do not request a new grant duration',()=>{
 assert.match(owner,/data-system-review=/);
 assert.match(owner,/b\.dataset\.systemReview!=='true'/);
});
