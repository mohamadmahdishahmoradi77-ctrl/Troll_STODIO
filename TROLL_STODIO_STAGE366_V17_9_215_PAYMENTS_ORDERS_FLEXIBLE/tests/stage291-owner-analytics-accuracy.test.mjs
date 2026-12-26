import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const index=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/031_analytics_query_indexes.sql',import.meta.url),'utf8');

test('analytics ingestion is rate-limited and sanitizes event name, page and metadata',()=>{
 assert.match(server,/const analyticsLimiter=rateLimit\(\{windowMs:60\*1000,max:60/);
 assert.match(server,/app\.post\('\/api\/analytics\/event',analyticsLimiter/);
 assert.match(server,/INVALID_EVENT_NAME/);
 assert.match(server,/ANALYTICS_EVENT_NAMES\.has\(name\)/);
 assert.match(server,/ANALYTICS_META_KEYS\.has\(key\)/);
 assert.ok(server.includes('split(/[?#]/)[0]'));
});
test('analytics summary is owner-only, bounded to 90 days and explicitly UTC',()=>{
 assert.match(server,/app\.get\('\/api\/analytics\/summary',requireOwner/);
 assert.match(server,/Math\.min\(90,Math\.max\(1,Number\(req\.query\.days\)\|\|30\)\)/);
 assert.match(server,/timezone:'UTC',database_timezone_verified:false/);
});
test('paid orders and revenue exclude free activations and require a verified reference',()=>{
 assert.match(server,/status IN \('paid','completed'\) AND gateway<>'free' AND amount>0 AND ref_id IS NOT NULL/);
 assert.match(server,/free_vip_activations/);
 assert.match(server,/pendingVipOrdersNow/);
});
test('VIP, incentive and blue-badge metrics are sourced from their actual database tables',()=>{
 assert.match(server,/FROM vip_grants/);
 assert.match(server,/FROM incentive_plans/);
 assert.match(server,/FROM incentive_participations/);
 assert.match(server,/FROM incentive_reward_events/);
 assert.match(server,/FROM incentive_reward_grants/);
 assert.match(server,/FROM blue_badge_grants/);
 assert.match(server,/FROM blue_badge_requests/);
});

test('analytics period queries have date-first indexes in migration and all runtime backends',()=>{
 assert.match(migration,/idx_analytics_created_at ON analytics_events\(created_at,event_name\)/);
 assert.match(migration,/idx_orders_analytics_period ON orders\(created_at,status,item_type,gateway\)/);
 assert.match(migration,/idx_incentive_reward_events_period ON incentive_reward_events\(created_at,event_type\)/);
 assert.match(db,/idx_analytics_created_at ON analytics_events\(created_at,event_name\)/);
 assert.match(db,/idx_orders_analytics_period ON orders\(created_at,status,item_type,gateway\)/);
 assert.match(db,/idx_incentive_reward_events_period ON incentive_reward_events\(created_at,event_type\)/);
});

test('analytics indexes use backend-compatible DDL for MySQL, PostgreSQL and SQLite',()=>{
 const mysql=db.slice(db.indexOf('if(mysqlEnabled)'),db.indexOf('else if(postgresEnabled)'));
 const pg=db.slice(db.indexOf('else if(postgresEnabled)'),db.indexOf('} else {\n  const Database'));
 assert.match(mysql,/CREATE INDEX idx_analytics_created_at ON analytics_events/);
 assert.doesNotMatch(mysql,/CREATE INDEX IF NOT EXISTS idx_analytics_created_at/);
 assert.match(pg,/CREATE INDEX IF NOT EXISTS idx_analytics_created_at/);
 assert.match(db,/sqlite\.exec\('CREATE INDEX IF NOT EXISTS idx_analytics_created_at/);
});
test('active VIP and badge totals use runtime start/expiry window evaluation',()=>{
 assert.match(server,/activeVip\.filter\(g=>vipGrantWindowActive\(g\.starts_at,g\.expires_at\)\)\.length/);
 assert.match(server,/activeBadges\.filter\(g=>vipGrantWindowActive\(g\.starts_at,g\.expires_at\)\)\.length/);
});
test('owner analytics UI offers 7/30/90-day windows and separates VIP, incentives and badges',()=>{
 assert.match(owner,/id="analyticsDays"/);
 assert.match(owner,/value="7"/);
 assert.match(owner,/value="30"/);
 assert.match(owner,/value="90"/);
 assert.match(owner,/VIP &amp; payments|VIP & payments/);
 assert.match(owner,/Incentive plans &amp; rewards|Incentive plans & rewards/);
 assert.match(owner,/Blue badges/);
 assert.match(owner,/analyticsBreakdown/);
});
test('main homepage emits privacy-safe page_view events without query parameters',()=>{
 assert.match(index,/name:'page_view'/);
 assert.match(index,/page:location\.pathname/);
 assert.match(index,/credentials:'same-origin'/);
});
test('dashboard labels verified paid sales separately from free VIP activations',()=>{
 assert.match(server,/today_free_vip_activations/);
 assert.match(owner,/Verified paid sales today/);
 assert.match(owner,/Free VIP activations today/);
});
