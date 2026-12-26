import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),db=read('db.js'),migration=read('migrations/028_blue_badge_lifecycle_events.sql'),automation=read('blue-badge-automation.js'),owner=read('owner.html'),account=read('account.html');

test('blue-badge schema links grants and requests and provides append-only event history',()=>{
 assert.match(db,/blue_badge_grants \([^;]*request_id VARCHAR\(191\) NULL, automation_key VARCHAR\(64\) NULL, eligibility_lost_at TIMESTAMP NULL/);
 assert.match(db,/blue_badge_requests \([^;]*grant_id VARCHAR\(191\) NULL, pending_key VARCHAR\(64\) NULL/);
 assert.match(db,/automation_key VARCHAR\(64\) NULL/);
 assert.match(db,/CREATE TABLE IF NOT EXISTS blue_badge_events/);
 for(const index of ['idx_blue_badge_events_grant','idx_blue_badge_events_user','idx_blue_badge_events_request'])assert.ok(db.includes(index));
 assert.match(migration,/uq_blue_badge_requests_pending_key/);
 assert.match(migration,/uq_blue_badge_grants_automation_key/);
 assert.match(migration,/CREATE TABLE IF NOT EXISTS blue_badge_events/);
});

test('pending badge requests use a unique user/plan key and legacy duplicate pending requests are superseded',()=>{
 assert.match(server,/createHash\('sha256'\)\.update\(`\$\{req\.user\.id\}:\$\{planId\}`\)/);
 assert.match(server,/ON CONFLICT\(pending_key\) DO NOTHING/);
 assert.match(automation,/createHash\('sha256'\)\.update\(`\$\{user\.id\}:\$\{plan\.id\}`\)/);
 assert.match(db,/uq_blue_badge_requests_pending_key/);
 assert.match(db,/Duplicate pending request superseded during migration/);
});

test('blue-badge automation mutates grants and emits events/notifications within transactions',()=>{
 assert.match(automation,/const transact = fn => typeof db\.transaction === 'function' \? db\.transaction\(fn\) : fn\(db\)/);
 for(const event of ['eligibility_lost_revoked','eligibility_lost_owner_review','eligibility_lost_keep_until_expiry','eligibility_recovered','automatically_renewed','automatically_issued'])assert.ok(automation.includes(event),`missing ${event}`);
 assert.match(automation,/await syncLedger\(tx,current\.id,'revoked'\)/);
 assert.match(automation,/await queueNotification\(tx/);
 assert.match(automation,/await queueOwnerNotifications\(tx/);
 assert.match(automation,/activeOther/);
 assert.match(automation,/ON CONFLICT\(automation_key\) DO NOTHING/);
 assert.match(automation,/blue-badge-auto:/);
 assert.match(automation,/expires_at IS NULL AND \? IS NULL/);
});

test('direct owner grant and revoke are transactional and send user notifications',()=>{
 const grantStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants',requireOwner");
 const revokeStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke',requireOwner",grantStart);
 const requestStart=server.indexOf("app.get('/api/admin/access/blue-badge-requests'",revokeStart);
 const grant=server.slice(grantStart,revokeStart),revoke=server.slice(revokeStart,requestStart);
 assert.match(grant,/db\.transaction\(async tx=>/);
 assert.match(grant,/eventType:'owner_granted'/);
 assert.match(grant,/eventKey:`badge:owner-grant:/);
 assert.match(revoke,/eventType:'owner_revoked'/);
 assert.match(revoke,/syncIncentiveLedgerGrantStatus\(tx,'blue_badge'/);
 assert.match(revoke,/eventKey:`badge:owner-revoke:/);
});

test('user badge request is transactional, deduplicated, linked and notifies both user and owner',()=>{
 const start=server.indexOf("app.post('/api/blue-badge/requests'");
 const end=server.indexOf("app.get('/api/admin/users'",start);
 const route=server.slice(start,end);
 assert.match(route,/db\.transaction\(async tx=>/);
 assert.match(route,/pending_key,status,request_note/);
 assert.match(route,/eventType:'request_submitted'/);
 assert.match(route,/queueBadgeOwnerNotifications/);
 assert.match(route,/eventKey:`badge:request:\$\{id\}:user`/);
 assert.match(route,/BADGE_ALREADY_ACTIVE/);
});

test('reviewed requests link the resulting grant and preserve system-review keep/revoke behavior',()=>{
 const start=server.indexOf("app.patch('/api/admin/access/blue-badge-requests/:id'");
 const end=server.indexOf("app.get('/api/admin/users'",start);
 const route=server.slice(start,end);
 assert.match(route,/request_id,source,expires_at,issued_by/);
 assert.match(route,/UPDATE blue_badge_requests SET grant_id=\? WHERE id=\?/);
 assert.match(route,/pending_key=NULL/);
 assert.match(route,/eventType:'request_approved_grant_issued'/);
 assert.match(route,/eventType:'request_rejected'/);
 assert.match(route,/eventType:'owner_review_kept'/);
 assert.match(route,/eventType:'owner_review_revoked'/);
 assert.match(route,/queueNotification\(tx/);
});

test('expiry closes linked pending review, records event, syncs incentive ledger and notifies user',()=>{
 const start=server.indexOf('async function expireAccessGrantsOnce');
 const end=server.indexOf('async function runScheduledBadgeAutomation',start);
 const fn=server.slice(start,end);
 assert.match(fn,/recordBlueBadgeEvent\(tx/);
 assert.match(fn,/owner_review_closed_expired/);
 assert.match(fn,/pending_key=NULL/);
 assert.match(fn,/syncIncentiveLedgerGrantStatus\(tx,rewardKind/);
 assert.match(fn,/badge:expiry:/);
});

test('account and owner APIs expose grant/request/event history and reviewer/linkage metadata',()=>{
 for(const endpoint of ["/api/profile/blue-badge/grants","/api/profile/blue-badge/requests","/api/profile/blue-badge/events","/api/admin/access/blue-badge-grants","/api/admin/access/blue-badge-requests"])assert.ok(server.includes(endpoint),`missing ${endpoint}`);
 assert.match(server,/issued_by_username/);
 assert.match(server,/reviewed_by_username/);
 assert.match(server,/event_history/);
 assert.match(server,/metadata_json/);
});

test('account and owner UIs display blue-badge grants, requests and lifecycle event history',()=>{
 assert.match(account,/Your blue-badge grants/);
 assert.match(account,/Your verification requests/);
 assert.match(account,/Blue-badge event history/);
 assert.match(account,/eligibility_lost_at/);
 assert.match(owner,/Events \('/);
 assert.match(owner,/Linked request \/ incentive/);
 assert.match(owner,/Request \/ system reason/);
 assert.match(owner,/data-system-review=/);
});

test('account deletion removes subject badge history and anonymizes badge event actors',()=>{
 assert.match(server,/DELETE FROM blue_badge_events WHERE user_id=\?/);
 assert.match(server,/UPDATE blue_badge_events SET actor_id=NULL WHERE actor_id=\?/);
 assert.match(server,/DELETE FROM blue_badge_grants WHERE user_id=\?/);
 assert.match(server,/DELETE FROM blue_badge_requests WHERE user_id=\?/);
});

test('owner badge grants have explicit plan-default, permanent and time-limited duration choices',()=>{
 assert.match(server,/durationMode==='permanent'/);
 assert.match(server,/durationMode==='time_limited'/);
 assert.match(server,/INVALID_DURATION_MODE/);
 assert.match(owner,/id="badgeDurationMode"/);
 assert.match(owner,/value="plan_default"/);
 assert.match(owner,/value="permanent"/);
 assert.match(owner,/value="time_limited"/);
 assert.match(owner,/badgeDaysWrap/);
});

test('automatic badge issuance has a unique cycle key and renewal uses a compare-and-set expiry',()=>{
 assert.match(db,/automation_key VARCHAR\(64\) NULL/);
 assert.match(db,/uq_blue_badge_grants_automation_key/);
 assert.match(automation,/automationKey=createHash\('sha256'\)/);
 assert.match(automation,/ON CONFLICT\(automation_key\) DO NOTHING/);
 assert.match(automation,/AND expires_at=\?/);
});

test('blue-badge event history is included in full database backups',()=>{
 const start=server.indexOf('const BACKUP_TABLES=');
 const end=server.indexOf(';',start);
 assert.ok(server.slice(start,end).includes("'blue_badge_events'"));
});

test('owner can create, pause, reactivate and manually evaluate blue-badge plans',()=>{
 assert.match(server,/app\.post\('\/api\/admin\/access\/blue-badge-plans',requireOwner/);
 assert.match(server,/normalizeBadgeCriteria\(rawCriteria\)/);
 assert.match(server,/BADGE_RENEWAL_REQUIRES_DURATION/);
 assert.match(server,/KEEP_UNTIL_EXPIRY_REQUIRES_DURATION/);
 assert.match(server,/app\.patch\('\/api\/admin\/access\/blue-badge-plans\/:id',requireOwner/);
 assert.match(server,/app\.post\('\/api\/admin\/access\/blue-badge-automation\/run',requireOwner/);
});

test('user-facing badge plan catalog explains criteria, duration and lifecycle policies',()=>{
 assert.match(server,/renewal_policy,loss_behavior,criteria_json FROM blue_badge_plans/);
 assert.match(account,/Conditions:/);
 assert.match(account,/Duration:/);
 assert.match(owner,/Criteria \/ duration/);
});
