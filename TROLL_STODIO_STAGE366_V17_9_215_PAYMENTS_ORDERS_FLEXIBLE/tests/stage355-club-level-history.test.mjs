import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),db=read('db.js'),club=read('tests/fixtures/club-legacy-stage358.fixture'),migration=read('migrations/039_club_level_history.sql'),checker=read('scripts/check-mysql-schema.mjs');
const rewardStart=server.indexOf('async function issueClubCurrencyRewardTx');
const rewardEnd=server.indexOf('async function recordIncentiveRewardEvent',rewardStart);
const reward=server.slice(rewardStart,rewardEnd);
const recalcStart=server.indexOf("app.put('/api/admin/club/levels',requireOwner");
const recalcEnd=server.indexOf("app.get('/api/admin/club/badge-families'",recalcStart);
const recalc=server.slice(recalcStart,recalcEnd);

test('Club level history has runtime schema, additive migration, and MySQL schema coverage',()=>{
 assert.match(db,/CREATE TABLE IF NOT EXISTS club_level_history/);
 assert.match(migration,/CREATE TABLE IF NOT EXISTS club_level_history/);
 assert.match(migration,/UNIQUE KEY uq_club_level_history_idempotency\(idempotency_key\)/);
 assert.match(checker,/club_level_history/);
});
test('level changes caused by XP rewards are recorded only after a real level transition',()=>{
 assert.match(reward,/previousLevel=Number\(/);
 assert.match(reward,/newLevel!==previousLevel/);
 assert.match(reward,/INSERT INTO club_level_history/);
 assert.match(reward,/incentive:\$\{participationId\}:level:/);
 assert.match(reward,/ON CONFLICT\(idempotency_key\) DO NOTHING/);
});
test('owner level-rule recalculation records actual changes and preserves level-50 badge evaluation',()=>{
 assert.match(recalc,/profilesToRecalculate/);
 assert.match(recalc,/previousLevel!==newLevel/);
 assert.match(recalc,/level_rules_recalculation/);
 assert.match(recalc,/ensureClubLevel50BadgeTx/);
});
test('member level history is authenticated, paginated and scoped to the current user',()=>{
 const start=server.indexOf("app.get('/api/club/level-history',requireAuth");
 const end=server.indexOf("app.get('/api/club/store'",start);
 const route=server.slice(start,end);
 assert.ok(start>=0&&end>start);assert.match(route,/WHERE user_id=\? ORDER BY created_at DESC,id DESC LIMIT \? OFFSET \?/);
 assert.match(route,/pageParams\(req,20,100\)/);
});
test('Club progress page renders paginated level-up and recalculation history',()=>{
 assert.match(club,/id="levelHistory"/);
 assert.match(club,/data-level-history-more/);
 assert.match(club,/get\('\/api\/club\/level-history\?page=1&limit=20'\)/);
 assert.match(club,/Level up/);assert.match(club,/Adjusted/);
});
test('level history participates in backup/restore and account deletion cleanup',()=>{
 assert.match(server,/const BACKUP_TABLES=\[[\s\S]*?'club_level_history'/);
 const start=server.indexOf("app.delete('/api/auth/account'");const end=server.indexOf("app.post('/api/auth/forgot'",start);
 assert.match(server.slice(start,end),/DELETE FROM club_level_history WHERE user_id=\?/);
});
