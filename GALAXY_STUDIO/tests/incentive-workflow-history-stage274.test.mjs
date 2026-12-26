import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=(name)=>fs.readFileSync(path.join(root,name),'utf8');
const server=read('server.js'),db=read('db.js'),migration=read('migrations/023_incentive_request_and_claim_workflow.sql');
const owner=read('owner.html'),account=read('account.html'),admin=read('admin.html');

test('Stage 271 schema and upgrade migration include independent request and issuance modes',()=>{
 for(const field of ['request_mode','issuance_mode']){assert.match(migration,new RegExp('ADD COLUMN '+field));assert.match(db,new RegExp(field+' VARCHAR\\(20\\)'));}
 for(const field of ['request_note','review_note','reviewed_by','reviewed_at','claimed_at'])assert.match(migration,new RegExp('ADD COLUMN '+field));
 assert.match(migration,/reward_request_mode/);assert.match(migration,/reward_issuance_mode/);
});

test('Stage 271 request, review and claim endpoints enforce ownership and explicit reviewer permission',()=>{
 assert.match(server,/app\.post\('\/api\/incentive-participations\/:id\/request-reward',requireAuth/);
 assert.match(server,/app\.post\('\/api\/incentive-participations\/:id\/claim-reward',requireAuth/);
 assert.match(server,/app\.get\('\/api\/admin\/access\/incentive-reward-requests',requireAdmin/);
 assert.match(server,/app\.post\('\/api\/admin\/access\/incentive-reward-requests\/:id\/review',requireAdmin/);
 assert.match(server,/incentive:requests:review/);
 assert.match(server,/vip:manage/);
 assert.match(server,/vip:grant/);
 assert.match(server,/incentive:manage/);
 assert.match(server,/PLAN_HAS_PARTICIPANTS_CONFIG_LOCKED/);
 assert.match(server,/WHERE p\.id=\? AND p\.user_id=\?/);
});

test('Stage 271 reviewer approval supports manual claim and atomic grant ledger synchronization',()=>{
 assert.match(server,/approved_ready_to_claim/);
 assert.match(server,/finalizeIncentiveRewardTx/);
 assert.match(server,/UPDATE incentive_reward_grants SET grant_id=\?,status=\?/);
 assert.match(server,/ON CONFLICT\(participation_id,reward_kind\) DO NOTHING/);
 assert.match(server,/WHERE id=\? AND status=\?/);
});

test('Stage 271 UI exposes request and claim actions and separates the three workflow settings',()=>{
 assert.match(owner,/incentiveRequestMode/);assert.match(owner,/incentiveIssuanceMode/);assert.match(owner,/incentiveVerifyMode/);
 assert.match(owner,/incentiveRewardRequestsTable/);
 assert.match(owner,/data-incentive-edit/);
 assert.match(owner,/data-vip-plan-edit/);
 assert.match(account,/data-gt-incentive-request/);assert.match(account,/data-gt-incentive-claim/);
 assert.match(admin,/incentive:requests:review/);
 assert.match(admin,/data-admin-vip-edit/);
 assert.match(admin,/data-admin-vip-revoke/);
});

test('Stage 271 automation expires stale open participations and returns configuration errors',()=>{
 assert.match(server,/status='expired'.*reward_status=CASE/s);
 assert.match(server,/configurationErrors,expired/);
});

test('Stage 274 keeps an append-only event history in runtime schema, migration, account API and backups',()=>{
 assert.match(db,/CREATE TABLE IF NOT EXISTS incentive_reward_events/);
 assert.match(read('migrations/024_incentive_reward_event_history.sql'),/CREATE TABLE IF NOT EXISTS incentive_reward_events/);
 assert.match(server,/app\.get\('\/api\/profile\/incentive-reward-events',requireAuth/);
 assert.match(server,/DELETE FROM incentive_reward_events WHERE participation_id IN/);
 assert.match(server,/BACKUP_TABLES=\[[\s\S]*?'incentive_reward_events'[\s\S]*?\]/);
 assert.match(server,/recordIncentiveRewardEvent/);
 assert.match(server,/eventType:nextStatus==='revoked'\?'grant_revoked':'grant_expired'/);
});
