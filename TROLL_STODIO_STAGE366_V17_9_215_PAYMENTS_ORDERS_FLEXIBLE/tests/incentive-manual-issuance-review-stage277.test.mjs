import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const automation=source.slice(source.indexOf('async function runIncentiveAutomation()'),source.indexOf("app.get('/api/vip-plans'"));
const join=source.slice(source.indexOf("app.post('/api/incentive-plans/:id/join'"),source.indexOf("app.post('/api/incentive-participations/:id/complete'"));
const review=source.slice(source.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'"),source.indexOf("app.get('/api/admin/access/incentive-participations'"));
test('automatic verification with manual issuance enters the reviewer queue transactionally',()=>{
 assert.match(automation,/if\(plan\.issuance_mode==='manual'\)\{/);
 assert.match(automation,/UPDATE incentive_participations SET status='pending_review'/);
 assert.match(automation,/eventType:'automatic_review_requested',fromStatus:'in_progress',toStatus:'pending_review'/);
 assert.match(automation,/queueIncentiveReviewers\(tx,plan\.title/);
 assert.doesNotMatch(automation,/status='approved_ready_to_claim',reward_status='approved'.*issuance_mode==='manual'/s);
});
test('manual join with already-met automatic criteria also requires reviewer approval',()=>{
 assert.match(join,/if\(criteriaAlreadyMet&&plan\.issuance_mode==='manual'\)\{/);
 assert.match(join,/UPDATE incentive_participations SET status='pending_review'/);
 assert.match(join,/queueIncentiveReviewers\(tx,plan\.title/);
});
test('review approval is the gate before manual issuance becomes claimable and notification is atomic',()=>{
 assert.match(review,/const next=decision==='approved'\?'approved_ready_to_claim'/);
 assert.match(review,/decision==='approved'\?'approved':'not_issued'/);
 assert.match(review,/queueNotification\(tx,\{userId:row\.user_id,type:'incentive',title:'درخواست پاداش تأیید شد'/);
});
