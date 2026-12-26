import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('Stage 359 removed the legacy Club UI while the replacement page is independently restored in Stage 360',()=>{
 assert.equal(fs.existsSync(path.join(root,'club.html')),true);
 const index=read('index.html'),server=read('server.js'),gate=read('scripts/offline-release-gate.mjs');
 assert.doesNotMatch(index,/href=["']\/club(?:\.html)?["']/i);
 assert.doesNotMatch(index,/id=["']page-club["']/i);
 assert.doesNotMatch(index,/data-page=["']club["']/i);
 assert.match(server,/app\.get\(\['\/club','\/club\.html'\]/);
 assert.match(gate,/['"]club\.html['"]/);
});
test('club backend, schema, owner tools and admin order operations remain intact',()=>{
 const server=read('server.js'),db=read('db.js'),owner=read('owner.html'),admin=read('admin.html');
 for(const route of ['/api/club/summary','/api/club/leaderboard','/api/club/events','/api/admin/club/events']) assert.ok(server.includes(route),route);
 for(const table of ['club_profiles','club_xp_ledger','club_coin_wallets','club_coin_ledger','club_events']) assert.ok(db.includes(table),table);
 assert.match(owner,/data-tab="club"/);
 assert.match(admin,/clubOrders/);
});
