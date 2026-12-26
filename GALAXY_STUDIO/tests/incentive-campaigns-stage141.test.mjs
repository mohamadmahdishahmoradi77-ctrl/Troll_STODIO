import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const routeStart=server.indexOf("app.patch('/api/admin/access/incentive-participations/:id'");
const routeEnd=server.indexOf("app.get('/api/blue-badge/plans'",routeStart);
const route=server.slice(routeStart,routeEnd);
test('owner review and custom reward delivery use database transactions',()=>{
 assert.ok(routeStart>=0&&routeEnd>routeStart);
 assert.equal((route.match(/db\.transaction\(async tx=>/g)||[]).length,2);
 assert.match(route,/Incentive reward delivery transaction failed/);
 assert.match(route,/Incentive participation review transaction failed/);
});
test('custom reward ledger is created atomically on approval and marked issued on delivery',()=>{
 assert.match(route,/INSERT INTO incentive_reward_grants/);
 assert.match(route,/ON CONFLICT\(participation_id,reward_kind\) DO NOTHING/);
 assert.match(route,/UPDATE incentive_reward_grants SET status='issued'/);
 assert.match(db,/UNIQUE\(participation_id,reward_kind\)/);
});
test('legacy owner approval delegates incentive-linked VIP and badge grant issuance to the shared finalizer',()=>{
 assert.match(route,/finalizeIncentiveRewardTx\(tx,id,req\.user\.id,'pending_review'\)/);
 assert.match(server,/INSERT INTO vip_grants/);
 assert.match(server,/INSERT INTO blue_badge_grants/);
 assert.match(db,/async transaction\(fn\)/);
});
