import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),account=read('account.html'),owner=read('owner.html'),admin=read('admin.html');

test('account participation API returns every user-facing workflow state and reviewer identity',()=>{
 const start=server.indexOf("app.get('/api/profile/incentive-participations'");
 const end=server.indexOf("app.get('/api/profile/incentive-reward-events'",start);
 const route=server.slice(start,end);
 for(const field of ['completion_note','request_note','review_note','reviewed_by','reviewed_at','claimed_at','reward_status','verification_mode','request_mode','issuance_mode','start_mode','reviewed_by_username','config_snapshot'])assert.ok(route.includes(field),`missing ${field}`);
 assert.match(route,/criteria_progress/);
});

test('account UI covers all participation statuses, notes, reviewer history and reward states',()=>{
 for(const status of ['in_progress','ready_to_request','pending_review','needs_info','approved_ready_to_claim','completed','rejected','expired'])assert.ok(account.includes(status),`missing ${status}`);
 for(const field of ['completion_note','request_note','review_note','reviewed_at','reviewed_by_username','metadata'])assert.ok(account.includes(field),`missing ${field}`);
 assert.match(account,/Reward plan:/);
 assert.match(account,/Full event history/);
 assert.match(account,/from_status/);
 assert.match(account,/to_status/);
 assert.match(account,/pending_delivery/);
});

test('automatic verification does not show a manual completion action',()=>{
 assert.match(account,/x\.status==='in_progress'&&x\.verification_mode==='manual'\?/);
 assert.match(account,/x\.status==='in_progress'&&x\.verification_mode==='automatic'\?/);
 assert.match(account,/Your progress is checked automatically/);
});

test('needs-info resubmission requires a non-empty note in both UI and server',()=>{
 assert.match(server,/if\(p\.status==='needs_info'&&!note\)return \{noteRequired:true\}/);
 assert.match(server,/REQUESTED_INFORMATION_REQUIRED/);
 assert.match(account,/Please provide the information requested by the reviewer/);
 assert.match(account,/requiresInfo&&!note\.trim\(\)/);
});

test('review queue exposes snapshot criteria, reward entitlement, reviewer and full event metadata',()=>{
 const start=server.indexOf("app.get('/api/admin/access/incentive-reward-requests'");
 const end=server.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'",start);
 const route=server.slice(start,end);
 for(const field of ['config_snapshot_json','request_note','completion_note','review_note','reviewed_at','reviewed_by_username','reward_entitlement','reward_config','snapshot_version','review_actionable','criteria_progress','metadata'])assert.ok(route.includes(field),`missing ${field}`);
 assert.match(route,/status==='pending_review'/);
 assert.match(route,/review_actionable=row\.status==='pending_review'/);
});

test('needs-info entries are visible but have no reviewer action until the user resubmits',()=>{
 assert.match(owner,/x\.review_actionable\?/);
 assert.match(owner,/Waiting for user information; review resumes after resubmission/);
 assert.match(admin,/x\.review_actionable\?/);
 assert.match(admin,/Awaiting user information; no review action until resubmitted/);
 assert.match(server,/p\.status IN \('pending_review','needs_info'\)/);
 assert.match(server,/p\.status='pending_review'/);
});

test('resubmission resets previous review fields and records a new event',()=>{
 const start=server.indexOf("app.post('/api/incentive-participations/:id/request-reward'");
 const end=server.indexOf("app.post('/api/incentive-participations/:id/claim-reward'",start);
 const route=server.slice(start,end);
 assert.match(route,/request_note=\?,review_note=NULL,reviewed_by=NULL,reviewed_at=NULL/);
 assert.match(route,/eventType:'reward_requested'/);
 assert.match(route,/incentive:event:\$\{notificationEventId\}/);
});

test('owner and admin review rows show completion/request/reviewer notes, timestamps and reward snapshots',()=>{
 for(const source of [owner,admin]){
  assert.match(source,/Completion note:/);
  assert.match(source,/Request note:/);
  assert.match(source,/Last reviewed:/);
  assert.match(source,/Reviewer note:/);
  assert.match(source,/Reward plan:/);
  assert.match(source,/History \('/);
 }
});

test('reviewer reason is saved as the review note and required for needs-info/rejection',()=>{
 const start=server.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'");
 const end=server.indexOf("app.get('/api/admin/access/incentive-participations'",start);
 const route=server.slice(start,end);
 assert.match(route,/req\.body\?\.reason/);
 assert.match(route,/decision!=='approved'&&note\.length<3/);
 assert.match(owner,/body:JSON\.stringify\(\{decision:b\.dataset\.rewardRequestDecision,reason\}\)/);
 assert.match(admin,/body:JSON\.stringify\(\{decision,reason\}\)/);
});

test('verification and VIP account tab remains present alongside the new incentive workflow',()=>{
 assert.match(account,/tab==='verification'/);
 assert.match(account,/gtApi\('\/profile\/vip-grants'\)/);
 assert.match(account,/Your VIP access and renewal history/);
});

test('owner and admin review queue show the four independent workflow axes',()=>{
 for(const source of [owner,admin]){
  assert.match(source,/Start '\+esc\(x\.start_mode/);
  assert.match(source,/Verify '\+esc\(x\.verification_mode/);
  assert.match(source,/Request '\+esc\(x\.request_mode/);
  assert.match(source,/Issue '\+esc\(x\.issuance_mode/);
 }
});
