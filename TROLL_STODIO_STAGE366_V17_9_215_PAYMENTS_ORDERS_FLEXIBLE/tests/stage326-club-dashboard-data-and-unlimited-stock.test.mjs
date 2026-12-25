import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js');
const club=read('tests/fixtures/club-legacy-stage358.fixture');
const summaryStart=server.indexOf("app.get('/api/club/summary',requireAuth");
const summaryEnd=server.indexOf("app.get('/api/club/store',requireAuth",summaryStart);
const summary=server.slice(summaryStart,summaryEnd);

test('Club summary supplies the exact participant/reward counters and caps rendered by the dashboard',()=>{
 assert.match(summary,/participant_limit,p\.participant_count,p\.reward_limit,p\.reward_count/);
 assert.match(summary,/p\.reward_description/);
 assert.match(club,/Participants: \$\{fmt\(x\.participant_count\)\}/);
 assert.match(club,/Rewards: \$\{fmt\(x\.reward_count\)\}/);
});

test('Club summary supplies the saved incentive image and hides exhausted reward-cap plans',()=>{
 assert.match(summary,/COALESCE\(m\.optimized_webp,m\.path\) image_url/);
 assert.match(summary,/LEFT JOIN images m ON m\.id=p\.image_id/);
 assert.match(summary,/p\.reward_limit IS NULL OR p\.reward_count<p\.reward_limit/);
 assert.match(club,/x\.image_url/);
});

test('Club dashboard provides a direct route to the real incentive-plan detail flow',()=>{
 assert.match(club,/href="\/#incentive-plans"/);
 assert.match(server,/app\.get\('\/api\/incentive-plans'/);
});

test('unlimited inventory is purchasable while unknown and empty inventory remain blocked',()=>{
 assert.match(club,/if\(item\.inventory===null\)return'unlimited'/);
 assert.match(club,/stock==='available'\|\|stock==='unlimited'/);
 assert.match(club,/stock==='empty'\?'\<span class="tag">Out of stock/);
 assert.match(club,/Purchase unavailable/);
});

test('Club Store still exposes only active scheduled items backed by published packs',()=>{
 const storeStart=server.indexOf("app.get('/api/club/store',requireAuth");
 const storeEnd=server.indexOf("app.get('/api/admin/club/levels'",storeStart);
 const route=server.slice(storeStart,storeEnd);
 assert.match(route,/s\.status='active'/);
 assert.match(route,/p\.status='published'/);
 assert.match(route,/s\.starts_at IS NULL OR s\.starts_at<=CURRENT_TIMESTAMP/);
 assert.match(route,/s\.ends_at IS NULL OR s\.ends_at>=CURRENT_TIMESTAMP/);
});

test('Club page remains separate from VIP and uses the authenticated Club API',()=>{
 assert.doesNotMatch(club,/VIP Membership|VIP plans/i);
 assert.match(club,/get\('\/api\/club\/summary'\)/);
 assert.match(club,/get\('\/api\/club\/store'\)/);
});
