import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club Blue Badge history endpoint is authenticated and filters only automatic level-50 awards',()=>{
 const start=server.indexOf("app.get('/api/club/blue-badge-history',requireAuth");
 const end=server.indexOf("app.get('/api/club/level-history'",start);
 const route=server.slice(start,end);
 assert.ok(start>=0&&end>start);assert.match(route,/WHERE user_id=\?/);
 assert.match(route,/event_type='club_level_50_auto_granted'/);
});
test('Club UI displays permanent Blue Badge issuance history separately from other badge workflows',()=>{
 assert.match(club,/id="blueBadgeHistory"/);
 assert.match(club,/get\('\/api\/club\/blue-badge-history'\)/);
 assert.match(club,/Permanent Blue Badge history/);
 assert.match(club,/other verification workflows are not mixed/);
});
