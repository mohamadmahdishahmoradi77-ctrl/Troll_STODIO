import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const account=server.slice(server.indexOf("app.delete('/api/auth/account'"),server.indexOf("app.post('/api/auth/forgot'"));
const currencyStart=server.indexOf('async function issueClubCurrencyRewardTx(');
const currencyEnd=server.indexOf('async function recordIncentiveRewardEvent',currencyStart);
const currency=server.slice(currencyStart,currencyEnd);
const automationStart=server.indexOf('async function runIncentiveAutomation');
const automationEnd=server.indexOf("app.get('/api/vip-plans'",automationStart);
const automation=server.slice(automationStart,automationEnd);

test('XP and Coins incentive credits use separate idempotency keys and return direct ledger row IDs',()=>{
 assert.match(currency,/const key=`incentive:\$\{participationId\}:xp`,ledgerId=crypto\.randomUUID\(\)/);
 assert.match(currency,/const key=`incentive:\$\{participationId\}:coins`,ledgerId=crypto\.randomUUID\(\)/);
 assert.match(currency,/xpLedgerId=\(await tx\.get\('SELECT id FROM club_xp_ledger WHERE idempotency_key=\?'\,\[key\]\)\)\?\.id\|\|null/);
 assert.match(currency,/SELECT id,balance_after FROM club_coin_ledger WHERE idempotency_key=\?/);
 assert.match(currency,/xp_ledger_id:xpLedgerId,coin_ledger_id:coinLedgerId/);
});

test('currency rewards remain positive-only and update wallet/profile only when the idempotent ledger insert wins',()=>{
 assert.match(currency,/xp<0\|\|xp>1000000000/);
 assert.match(currency,/coins<0\|\|coins>1000000000/);
 assert.match(currency,/ON CONFLICT\(idempotency_key\) DO NOTHING/);
 assert.match(currency,/if\(Number\(inserted\?\.affectedRows\?\?inserted\?\.changes\?\?inserted\?\.rowCount\?\?0\)>0\)\{/);
 assert.match(currency,/UPDATE club_profiles SET xp_balance=xp_balance\+\?/);
 assert.match(currency,/UPDATE club_coin_wallets SET balance=balance\+\?/);
});

test('XP and Coins ledger entries are issued inside the same finalization transaction and copied into the grant detail',()=>{
 const start=server.indexOf('async function finalizeIncentiveRewardTx');
 const end=server.indexOf("app.post('/api/incentive-participations/:id/claim-reward'",start);
 const finalize=server.slice(start,end);
 assert.match(finalize,/issueClubCurrencyRewardTx\(tx,\{participationId,userId:row\.user_id/);
 assert.match(finalize,/detail_json\s*\) VALUES[\s\S]*?JSON\.stringify\(\{\.\.\.detail,actor_id:actorId,finalized_at:now\}\)/);
 assert.match(finalize,/UPDATE incentive_reward_grants SET grant_id=\?,status=\?,detail_json=\?/);
});

test('expired unclaimed approvals clear the reservation timestamp and expire the grant ledger row',()=>{
 assert.match(automation,/const expiredAt=new Date\(\)\.toISOString\(\)/);
 assert.match(automation,/reward_slot_reserved_at=CASE WHEN reward_status='approved' THEN NULL ELSE reward_slot_reserved_at END/);
 assert.match(automation,/expired_at:expiredAt/);
 assert.match(automation,/releaseIncentiveRewardSlotTx\(tx,row\.plan_id\)/);
 assert.match(automation,/status IN \('pending','approved'\)/);
 assert.match(automation,/SET status='expired',detail_json=\?/);
});

test('account deletion releases every reserved slot before deleting all related reward and participation ledgers',()=>{
 const rewardUpdate=account.indexOf('UPDATE incentive_plans SET reward_count=');
 const deleteParticipation=account.indexOf('DELETE FROM incentive_participations WHERE user_id=?');
 const deleteXp=account.indexOf('DELETE FROM club_xp_ledger WHERE user_id=?');
 const deleteCoins=account.indexOf('DELETE FROM club_coin_ledger WHERE user_id=?');
 assert.ok(rewardUpdate>=0&&deleteParticipation>rewardUpdate&&deleteXp>rewardUpdate&&deleteCoins>rewardUpdate);
 assert.match(account,/p\.reward_slot_reserved_at IS NOT NULL/);
 assert.doesNotMatch(account,/reward_issued_at IS NULL AND p\.reward_status IN \('approved','pending_delivery'\)/);
});

test('level-50 Blue Badge cannot be revoked through the generic owner grant endpoint',()=>{
 const start=server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke'");
 const end=server.indexOf("app.get('/api/admin/access/blue-badge-requests'",start);
 const route=server.slice(start,end);
 assert.match(route,/grant\.source==='club_level_50'/);
 assert.match(route,/LEVEL_50_BLUE_BADGE_PERMANENT/);
 assert.match(server,/source:'club_level_50',permanent:true,automatic:true/);
});

test('level-50 Blue Badge reconciliation restores legacy revoked/expired grants and never auto-expires this source',()=>{
 const start=server.indexOf('async function ensureClubLevel50BadgeTx');
 const end=server.indexOf('async function queueBadgeOwnerNotifications',start);
 const ensure=server.slice(start,end);
 assert.match(ensure,/automationKey=`club-level-50:\$\{userId\}`/);
 assert.match(ensure,/existing\.status!=='active'\|\|existing\.revoked_at\|\|existing\.expires_at!==null/);
 assert.match(ensure,/SET status='active',expires_at=NULL,revoked_at=NULL/);
 assert.match(ensure,/blue_badge_awarded_at=COALESCE/);
 assert.match(server,/SELECT user_id FROM club_profiles WHERE current_level>=50 OR blue_badge_awarded_at IS NOT NULL/);
 assert.match(server,/clubLevel50ReconciliationDone/);
 const expiryStart=server.indexOf('async function expireAccessGrantsOnce');const expiryEnd=server.indexOf('async function ensureClubLevel50BadgeTx',expiryStart);const expiry=server.slice(expiryStart,expiryEnd);assert.match(expiry,/expires_at IS NOT NULL AND \(source IS NULL OR source<>'club_level_50'\)/);
});

test('manual review transitions update an existing reward grant ledger row after needs-info resubmission',()=>{
 const start=server.indexOf("app.post('/api/admin/access/incentive-reward-requests/:id/review'");
 const end=server.indexOf("app.get('/api/admin/access/incentive-participations'",start);
 const review=server.slice(start,end);
 assert.match(review,/const ledgerStatus=decision==='approved'\?'approved':decision==='rejected'\?'rejected':'pending'/);
 assert.match(review,/UPDATE incentive_reward_grants SET status=\?,detail_json=\?/);
 const legacyStart=server.indexOf("app.patch('/api/admin/access/incentive-participations/:id',requireOwner");
 const legacyEnd=server.indexOf("app.get('/api/blue-badge/plans'",legacyStart);
 const legacy=server.slice(legacyStart,legacyEnd);
 assert.match(legacy,/SET status='rejected',detail_json=\?/);
 assert.match(legacy,/SET status='approved',detail_json=\?/);
});

test('VIP and Blue Badge expiry/revocation synchronizes incentive grant history without deleting the reward record',()=>{
 const start=server.indexOf('async function syncIncentiveLedgerGrantStatus');
 const end=server.indexOf('// Persist expiry as a lifecycle state',start);
 const sync=server.slice(start,end);
 assert.match(sync,/UPDATE incentive_reward_grants SET status=\?,detail_json=\?/);
 assert.match(sync,/UPDATE incentive_participations SET reward_status=\?/);
 assert.match(sync,/eventType:nextStatus==='revoked'\?'grant_revoked':'grant_expired'/);
 assert.match(server,/expireAccessGrantsOnce/);
});
