import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const server=read('../server.js'),db=read('../db.js'),owner=read('../owner.html'),club=read('fixtures/club-legacy-stage358.fixture'),account=read('../account.html'),migration=read('../migrations/035_incentive_plan_reward_cap.sql');
const automaticStart=server.indexOf('async function issueAutomaticIncentiveReward');
const automaticEnd=server.indexOf('async function runIncentiveAutomation',automaticStart);
const automatic=server.slice(automaticStart,automaticEnd);
const finalizeStart=server.indexOf('async function finalizeIncentiveRewardTx');
const finalizeEnd=server.indexOf("app.post('/api/incentive-participations/:id/claim-reward'",finalizeStart);
const finalize=server.slice(finalizeStart,finalizeEnd);

test('reward limit is optional, positive and stored when an incentive plan is created',()=>{
 const start=server.indexOf("app.post('/api/admin/incentive-plans',requireAdmin");
 const end=server.indexOf("app.get('/api/admin/access/incentive-plans'",start);
 const route=server.slice(start,end);
 assert.match(route,/rewardLimit=req\.body\?\.reward_limit==null\|\|req\.body\?\.reward_limit===''\?null:Number\(req\.body\.reward_limit\)/);
 assert.match(route,/rewardLimit>=1&&rewardLimit<=1000000/);
 assert.match(route,/participant_limit,reward_limit,image_id,created_by/);
});

test('reward capacity is reserved with an atomic conditional counter update',()=>{
 assert.match(server,/UPDATE incentive_plans SET reward_count=reward_count\+1[\s\S]*?reward_limit IS NULL OR reward_count<reward_limit/);
 assert.match(server,/async function releaseIncentiveRewardSlotTx/);
 assert.match(server,/participant_count<participant_limit\) AND \(reward_limit IS NULL OR reward_count<reward_limit\)/);
});

test('automatic rewards reserve one slot before changing participation or issuing grants',()=>{
 const reserve=automatic.indexOf('reserveIncentiveRewardSlotTx(tx,row.plan_id)');
 const claim=automatic.indexOf("UPDATE incentive_participations SET status='completed'");
 const grant=automatic.indexOf('issueClubCurrencyRewardTx');
 assert.ok(reserve>=0&&claim>reserve&&grant>claim);
 assert.match(automatic,/reward_slot_reserved_at=COALESCE\(reward_slot_reserved_at,\?\)/);
 assert.match(automatic,/if\(reserveSlot\)await releaseIncentiveRewardSlotTx/);
});

test('manual claim and automatic review share the reward-cap reservation path',()=>{
 assert.ok(finalize.includes('reserveIncentiveRewardSlotTx(tx,row.plan_id)'));
 assert.ok(finalize.includes('reward_slot_reserved_at=COALESCE(reward_slot_reserved_at,?)'));
 assert.match(finalize,/if\(reserveSlot\)await releaseIncentiveRewardSlotTx/);
 const reviewStart=server.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'");
 const reviewEnd=server.indexOf("app.get('/api/admin/access/incentive-participations'",reviewStart);
 const review=server.slice(reviewStart,reviewEnd);
 assert.match(review,/finalized\.rewardLimitReached\|\|finalized\.conflict/);
 assert.match(review,/INCENTIVE_REWARD_LIMIT_REACHED/);
});

test('manual approval reserves the reward slot before the user claim and expiry releases an unused reservation',()=>{
 const reviewStart=server.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'");
 const reviewEnd=server.indexOf("app.get('/api/admin/access/incentive-participations'",reviewStart);
 const review=server.slice(reviewStart,reviewEnd);
 const manual=review.indexOf("const next=decision==='approved'?");
 assert.ok(manual>=0);
 const manualBlock=review.slice(manual,review.indexOf("const notificationEventId",manual));
 assert.match(manualBlock,/reserveIncentiveRewardSlotTx\(tx,row\.plan_id\)/);
 assert.match(manualBlock,/reward_slot_reserved_at=CASE WHEN \?='approved'/);
 assert.match(manualBlock,/releaseIncentiveRewardSlotTx\(tx,row\.plan_id\)/);
 const staleStart=server.indexOf('async function runIncentiveAutomation');
 const staleEnd=server.indexOf("app.get('/api/vip-plans'",staleStart);
 const stale=server.slice(staleStart,staleEnd);
 assert.match(stale,/row\.reward_status==='approved'&&row\.reward_slot_reserved_at/);
 assert.match(stale,/releaseIncentiveRewardSlotTx\(tx,row\.plan_id\)/);
});

test('legacy owner automatic approval delegates to the same capped finalization function',()=>{
 const start=server.indexOf("app.patch('/api/admin/access/incentive-participations/:id',requireOwner");
 const end=server.indexOf("app.get('/api/blue-badge/plans'",start);
 const route=server.slice(start,end);
 assert.match(route,/finalizeIncentiveRewardTx\(tx,id,req\.user\.id,'pending_review'\)/);
 assert.match(route,/outcome\.rewardLimitReached/);
});

test('owner can adjust reward limit but cannot lower it below the reserved reward count',()=>{
 const start=server.indexOf("app.patch('/api/admin/access/incentive-plans/:id',requireAdmin");
 const end=server.indexOf("app.post('/api/admin/access/incentive-automation/run'",start);
 const route=server.slice(start,end);
 assert.match(route,/reward_count,reward_limit FROM incentive_plans/);
 assert.match(route,/REWARD_LIMIT_BELOW_CURRENT_COUNT/);
 assert.match(route,/reward_count<=\? OR \? IS NULL/);
});

test('reward capacity is exposed to users and editable in the owner console',()=>{
 assert.match(server,/p\.reward_limit,p\.reward_count,p\.image_id/);
 assert.match(club,/Rewards: \$\{fmt\(x\.reward_count\)\} \/ \$\{x\.reward_limit==null\?'Unlimited':fmt\(x\.reward_limit\)\}/);
 assert.match(account,/<strong>Rewards:<\/strong>/);
 assert.match(account,/INCENTIVE_REWARD_LIMIT_REACHED/);
 assert.match(account,/joinedResult\.reward_limit_reached/);
 assert.match(account,/Contact the owner if the cap needs to be increased/);
 assert.match(owner,/Reward limit reached\. Increase the cap/);
 assert.match(owner,/id="incentiveRewardLimit"/);
 assert.match(owner,/data-save-incentive-reward-limit/);
 assert.match(owner,/reward_limit:\$\('#incentiveRewardLimit'\)\.value===''\?null:Number\(/);
});

test('runtime schemas and migration backfill existing issued or pending-delivery reward slots',()=>{
 assert.match(db,/reward_limit INTEGER, reward_count INTEGER NOT NULL DEFAULT 0/);
 assert.match(db,/reward_slot_reserved_at TIMESTAMP NULL/);
 assert.match(db,/reward_slot_reserved_at=COALESCE\(reward_slot_reserved_at,reward_issued_at,completed_at,created_at\)/);
 assert.match(db,/reward_count=\(SELECT COUNT\(\*\) FROM incentive_participations p WHERE p\.plan_id=i\.id AND p\.reward_slot_reserved_at IS NOT NULL\)/);
 assert.match(migration,/information_schema\.COLUMNS/);
 assert.match(migration,/COLUMN_NAME='reward_limit'/);
 assert.match(migration,/COLUMN_NAME='reward_count'/);
 assert.match(migration,/COLUMN_NAME='reward_slot_reserved_at'/);
});
