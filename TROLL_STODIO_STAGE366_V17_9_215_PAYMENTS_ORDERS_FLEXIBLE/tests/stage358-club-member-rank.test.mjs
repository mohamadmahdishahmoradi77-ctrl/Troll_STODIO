import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('leaderboard calculates the authenticated member rank from the full active population, not only the top-100 slice',()=>{
 const start=server.indexOf("app.get('/api/club/leaderboard',requireAuth");
 const end=server.indexOf("app.get('/api/club/orders'",start);
 const route=server.slice(start,end);
 assert.ok(start>=0&&end>start);assert.match(route,/SELECT COUNT\(\*\)\+1 rank FROM club_profiles/);
 assert.match(route,/WHERE user_id=\?/);assert.match(route,/my_rank:myRank/);
 assert.match(route,/p\.user_id ASC/);
});
test('Club progress displays the server-calculated current member rank',()=>{
 assert.match(club,/id="memberRank"/);
 assert.match(club,/renderLeaderboard\(ranking\.ranking\|\|\[\],ranking\.my_rank\)/);
 assert.match(club,/Your current leaderboard rank/);
});
