import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
const start=server.indexOf("app.get('/api/club/incentives',requireAuth");
const end=server.indexOf("app.get('/api/club/summary'",start);
const route=server.slice(start,end);
test('Club incentive catalogue is authenticated and includes published upcoming, active, full and ended plans',()=>{
 assert.ok(start>=0&&end>start);assert.match(route,/WHERE p\.status='active'/);
 for(const phase of ['upcoming','ended','full','active'])assert.ok(route.includes(`'${phase}'`),`missing ${phase} phase`);
 assert.match(route,/participant_count/);assert.match(route,/reward_count/);assert.match(route,/criteria_json/);assert.match(route,/validateIncentiveCriteria/);
});
test('automatic plans are never exposed with a manual join action',()=>{
 assert.match(route,/can_join:p\.phase==='active'&&p\.start_mode!=='automatic'/);
 assert.match(club,/x\.start_mode==='automatic'&&phase==='active'/);
});
test('Club UI distinguishes plan phases and preserves a member participation history',()=>{
 for(const label of ['Upcoming','Ended','Capacity reached','Already joined','Join plan'])assert.ok(club.includes(label));
 assert.match(club,/data-join-plan/);assert.match(club,/participationHistory/);assert.match(club,/Conditions:<\/strong>/);
});
test('reward/review event history is read from the authenticated member endpoint',()=>{
 assert.match(club,/get\('\/profile\/incentive-reward-events'\)/);
 assert.match(club,/function renderRewardEvents\(rows\)/);
 assert.match(club,/id="rewardHistory"/);
});
