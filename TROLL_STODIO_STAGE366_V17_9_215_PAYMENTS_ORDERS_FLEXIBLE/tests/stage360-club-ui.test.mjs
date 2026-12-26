import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const html=fs.readFileSync(new URL('../club.html',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const gate=fs.readFileSync(new URL('../scripts/offline-release-gate.mjs',import.meta.url),'utf8');
const sw=fs.readFileSync(new URL('../sw.js',import.meta.url),'utf8');
test('new Club UI exposes the approved seven-part information architecture',()=>{
 for(const p of ['home','assets','progress','incentives','store','community','help'])assert.match(html,new RegExp(`data-page="${p}"`));
 assert.match(html,/bottom-nav/);assert.match(html,/@media\(max-width:720px\)/);
});
test('Club UI reads authenticated live API data and uses server-derived XP and badge state',()=>{
 for(const api of ['/api/club/summary','/api/club/incentives','/api/club/ledger','/api/club/level-history','/api/club/store','/api/club/events','/api/club/community-activity','/api/club/orders','/api/profile/incentive-participations','/api/profile/incentive-reward-events'])assert.ok(html.includes(api),api);
 assert.match(html,/credentials:'same-origin'/);assert.match(html,/level_progress_percent/);assert.match(html,/blue_badge_awarded_at/);
});
test('Club write actions send CSRF token and idempotency key; VIP is not a Club menu item',()=>{
 assert.match(html,/X-CSRF-Token/);assert.match(html,/idempotency_key:key/);assert.match(html,/gt-club-purchase:/);assert.doesNotMatch(html,/data-page="vip"/i);
});
test('replacement Club page is explicitly served and included in offline requirements',()=>{
 assert.match(server,/app\.get\(\['\/club','\/club\.html'\]/);assert.match(gate,/club\.html/);assert.match(sw,/\/club\.html/);
});
