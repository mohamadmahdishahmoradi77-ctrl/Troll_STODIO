import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club community activity is authenticated, moderated and limited to published free content',()=>{
 const start=server.indexOf("app.get('/api/club/community-activity',requireAuth");
 const end=server.indexOf("app.get('/api/club/leaderboard'",start);
 const route=server.slice(start,end);
 assert.ok(start>=0&&end>start);assert.match(route,/r\.status='approved'/);
 assert.match(route,/g\.status='published'/);assert.match(route,/p\.status='published'/);
 assert.match(route,/COALESCE\(g\.access_level,'free'\)='free'/);
 assert.match(route,/COALESCE\(p\.access_level,'free'\)='free'/);
 assert.match(route,/LIMIT 20/);assert.match(route,/decorateBlueBadgeFlags/);
});
test('Club community page renders actual review activity and badge identity',()=>{
 assert.match(club,/id="communityActivity"/);
 assert.match(club,/get\('\/api\/club\/community-activity'\)/);
 assert.match(club,/function renderCommunityActivity\(rows\)/);
 assert.match(club,/Blue Badge/);
});
