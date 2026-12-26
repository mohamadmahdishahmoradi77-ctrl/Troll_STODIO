import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from './helpers/legacy-page-test.mjs';
const html=readFileSync(new URL('../club.html',import.meta.url),'utf8');
test('club shell uses the horizontal storefront-style navigation rather than a fixed dashboard sidebar',()=>{
 assert.match(html,/<nav class="club-nav" id="sideNav"/);
 assert.doesNotMatch(html,/<aside class="sidebar"/);
 assert.doesNotMatch(html,/<nav class="bottom-nav"/);
});
test('club keeps ADM horizontal storefront structure with the approved violet-pink-orange identity',()=>{
 for(const token of ['--bg:#100b18','--surface:#191225','--surface2:#21172f','--accent:#b77aff','--pink:#ff65b5','--orange:#ff9a4d','border-radius:12px']) assert.ok(html.includes(token),`missing ${token}`);
 assert.match(html,/\.club-nav\s+button\.active/);
 assert.match(html,/\.data-card:hover/);
});
test('all seven club sections remain reachable and existing API-driven actions remain present',()=>{
 for(const page of ['home','assets','progress','incentives','store','community','help']) assert.ok(html.includes(`data-page="${page}"`));
 for(const route of ['/api/club/summary','/api/club/incentives','/api/club/ledger','/api/club/store','/api/club/events','/api/club/orders']) assert.ok(html.includes(route));
 assert.match(html,/idempotency_key/);
 assert.match(html,/X-CSRF-Token/);
});
