import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFileSync } from './helpers/legacy-page-test.mjs';
const html=readFileSync(new URL('../club.html',import.meta.url),'utf8');
test('Stage 362 keeps ADM horizontal navigation and the seven approved club sections',()=>{
 for(const p of ['home','assets','progress','incentives','store','community','help'])assert.ok(html.includes(`data-page="${p}"`));
 assert.match(html,/<nav class="club-nav" id="sideNav"/);assert.doesNotMatch(html,/<nav class="bottom-nav"/);
});
test('Stage 362 member UI is English-only and uses the official brand asset',()=>{
 assert.match(html,/<html lang="en">/);assert.match(html,/assets\/images\/logo\.jpg/);assert.doesNotMatch(html,/[\u0600-\u06FF]/);
});
test('Stage 362 exposes the full member information architecture without inventing unavailable services',()=>{
 for(const label of ['Club Profile','GT Coins Wallet','XP History','Level Journey','Blue Badge','Achievements','Leaderboard','Progress Reports','Discover Programs','My Programs','Activities','My Rewards','Reward History','Available Benefits','Store Home','Categories','My Orders','Events','My Events','Calendar','Competitions','Community Activity','Top Members','Help Center','Club Rules','Contact Support'])assert.ok(html.includes(label),label);
 assert.match(html,/not currently exposed by the current API|not currently provided by the available member APIs|not exposed through the current club member API/);
});
test('Stage 362 preserves authenticated APIs, CSRF and idempotent purchase flow',()=>{
 for(const route of ['/api/club/summary','/api/club/incentives','/api/club/ledger','/api/club/level-history','/api/club/blue-badge-history','/api/club/store','/api/club/events','/api/club/community-activity','/api/club/leaderboard','/api/club/orders','/api/profile/incentive-participations','/api/profile/incentive-reward-events'])assert.ok(html.includes(route),route);
 assert.match(html,/credentials:'same-origin'/);assert.match(html,/X-CSRF-Token/);assert.match(html,/idempotency_key:key/);assert.match(html,/gt-club-purchase:/);
});
test('Stage 362 includes dedicated XP, GT Coins, Blue Badge and level artwork',()=>{
 for(const path of ['assets/club/currency/gt-coin.svg','assets/club/currency/xp-crystal.svg','assets/club/badges/blue-badge.svg','assets/club/levels/level-emblem.svg'])assert.ok(existsSync(new URL('../'+path,import.meta.url)),path);
});
