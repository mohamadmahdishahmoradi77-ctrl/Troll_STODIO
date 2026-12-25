import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('Stage 351 legacy Club UI is retained only as a private regression fixture',()=>{
  for(const section of ['home','assets','progress','incentives','store','community','help'])assert.match(html,new RegExp(`data-section="${section}"`));
  assert.match(server,/app\.get\(\['\/club','\/club\.html'\]/);
  assert.doesNotMatch(html,/VIP Membership|VIP plans|href="\/vip(?:\.html)?"/i);
});

test('Club page consumes authenticated summary, store, orders, incentives, participation and leaderboard APIs',()=>{
  for(const endpoint of ['/api/club/summary','/api/club/store','/api/club/orders','/api/club/leaderboard','/api/club/incentives','/profile/incentive-participations'])assert.ok(html.includes(endpoint),`missing ${endpoint}`);
  assert.match(html,/credentials:'same-origin'/);
  assert.match(html,/X-CSRF-Token/);
});

test('Club UI derives level progress from the server and fails closed for unknown store stock',()=>{
  assert.match(html,/d\.club\.level_progress_percent/);
  assert.match(html,/d\.club\.xp_to_next_level/);
  assert.match(html,/item\.inventory===undefined\)return'unknown'/);
  assert.match(html,/!Number\.isSafeInteger\(n\)\|\|n<0\)return'unknown'/);
  assert.match(html,/Purchase unavailable/);
});

test('Club purchase uses a session-persisted idempotency key and never renders a public download URL',()=>{
  assert.match(html,/gt-club-purchase:'\+b\.dataset\.buy/);
  assert.match(html,/sessionStorage\.getItem\(k\)/);
  assert.match(html,/sessionStorage\.setItem\(k,v\)/);
  assert.match(html,/sessionStorage\.removeItem\('gt-club-purchase:'\+b\.dataset\.buy\)/);
  assert.doesNotMatch(html,/private_url|download_url/);
});
