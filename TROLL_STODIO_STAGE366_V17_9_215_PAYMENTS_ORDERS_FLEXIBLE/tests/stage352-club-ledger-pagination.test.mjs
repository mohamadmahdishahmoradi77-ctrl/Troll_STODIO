import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
const start=server.indexOf("app.get('/api/club/ledger',requireAuth");
const end=server.indexOf("app.get('/api/admin/club/levels'",start);
const route=server.slice(start,end);
test('Club ledger pagination is authenticated and restricts table selection to XP or Coins',()=>{
 assert.ok(start>=0&&end>start);
 assert.match(route,/if\(!\['xp','coins'\]\.includes\(type\)\)return send\(res,422,'INVALID_CLUB_LEDGER_TYPE'\)/);
 assert.match(route,/type==='xp'\?'club_xp_ledger':'club_coin_ledger'/);
 assert.match(route,/WHERE user_id=\?/);
});
test('Club ledger pagination uses bounded shared page parameters and deterministic ordering',()=>{
 assert.match(route,/pageParams\(req,20,100\)/);
 assert.match(route,/ORDER BY created_at DESC,id DESC LIMIT \? OFFSET \?/);
 assert.match(route,/pageHeaders\(res,page,limit,total\)/);
});
test('Club assets view requests separate XP and Coins pages and supports loading more',()=>{
 assert.match(club,/\/api\/club\/ledger\?type=xp&page=1&limit=20/);
 assert.match(club,/\/api\/club\/ledger\?type=coins&page=1&limit=20/);
 assert.match(club,/data-ledger-more="xp"/);
 assert.match(club,/data-ledger-more="coins"/);
 assert.match(club,/data-ledger-more/);
 assert.match(club,/state\.items=append\?state\.items\.concat/);
});
