import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const server=read('../server.js'),db=read('../db.js'),owner=read('../owner.html'),club=read('fixtures/club-legacy-stage358.fixture'),account=read('../account.html'),migration=read('../migrations/034_incentive_plan_participant_limit.sql');

test('participant cap is optional, positive, bounded and stored with the incentive plan',()=>{
 const start=server.indexOf("app.post('/api/admin/incentive-plans',requireAdmin");
 const end=server.indexOf("app.get('/api/admin/access/incentive-plans'",start);
 const route=server.slice(start,end);
 assert.match(route,/participantLimit=req\.body\?\.participant_limit==null\|\|req\.body\?\.participant_limit===''\?null:Number\(req\.body\.participant_limit\)/);
 assert.match(route,/participantLimit>=1&&participantLimit<=1000000/);
 assert.match(route,/participant_limit,reward_limit,image_id,created_by/);
});

test('manual enrollment reserves a participant slot atomically and releases it on duplicate insert',()=>{
 assert.match(server,/UPDATE incentive_plans SET participant_count=participant_count\+1[\s\S]*?participant_limit IS NULL OR participant_count<participant_limit/);
 const start=server.indexOf("app.post('/api/incentive-plans/:id/join'");
 const end=server.indexOf("app.post('/api/incentive-participations/:id/complete'",start);
 const route=server.slice(start,end);
 assert.match(route,/reserveIncentiveParticipantSlotTx\(tx,plan\.id\)/);
 assert.match(route,/if\(!Number\(inserted\?\.affectedRows/);
 assert.match(route,/releaseIncentiveParticipantSlotTx\(tx,plan\.id\)/);
 assert.match(route,/INCENTIVE_PARTICIPANT_LIMIT_REACHED/);
});

test('automatic enrollment uses the same atomic participant cap',()=>{
 const start=server.indexOf('async function runIncentiveAutomation');
 const end=server.indexOf("app.get('/api/vip-plans'",start);
 const code=server.slice(start,end);
 assert.match(code,/reserveIncentiveParticipantSlotTx\(tx,plan\.id\)/);
 assert.match(code,/releaseIncentiveParticipantSlotTx\(tx,plan\.id\)/);
});

test('owner can raise or remove the cap but cannot set it below the current participant count',()=>{
 const start=server.indexOf("app.patch('/api/admin/access/incentive-plans/:id',requireAdmin");
 const end=server.indexOf("app.post('/api/admin/access/incentive-automation/run'",start);
 const route=server.slice(start,end);
 assert.match(route,/participant_count,participant_limit,reward_count,reward_limit FROM incentive_plans/);
 assert.match(route,/PARTICIPANT_LIMIT_BELOW_CURRENT_COUNT/);
 assert.match(route,/participant_limit=\?/);
 assert.match(route,/participant_count<=\? OR \? IS NULL/);
});

test('public API exposes participant capacity and Club page displays it',()=>{
 assert.match(server,/p\.participant_limit,p\.participant_count,p\.reward_limit,p\.reward_count,p\.image_id/);
 assert.match(club,/Participants: \$\{fmt\(x\.participant_count\)\} \/ \$\{x\.participant_limit==null\?'Unlimited':fmt\(x\.participant_limit\)\}/);
 assert.match(account,/Participant limit reached/);
 assert.match(account,/participantCount>=limit/);
 assert.match(account,/INCENTIVE_PARTICIPANT_LIMIT_REACHED/);
});

test('owner form creates and edits participant limits after participation without unlocking other plan settings',()=>{
 assert.match(owner,/id="incentiveParticipantLimit"/);
 assert.match(owner,/participant_limit:\$\('#incentiveParticipantLimit'\)\.value===''\?null:Number\(/);
 assert.match(owner,/data-save-incentive-limit/);
 assert.match(owner,/data-incentive-limit/);
 assert.match(owner,/Plan settings locked after participation/);
});

test('runtime schemas and migration backfill participant counters for existing plans',()=>{
 assert.match(db,/participant_limit INTEGER, participant_count INTEGER NOT NULL DEFAULT 0/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN participant_limit INT NULL/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN participant_count INT NOT NULL DEFAULT 0/);
 assert.match(db,/participant_count=\(SELECT COUNT\(\*\) FROM incentive_participations p WHERE p\.plan_id=i\.id\)/);
 assert.match(migration,/information_schema\.COLUMNS/);
 assert.match(migration,/COLUMN_NAME='participant_limit'/);
 assert.match(migration,/COLUMN_NAME='participant_count'/);
});
