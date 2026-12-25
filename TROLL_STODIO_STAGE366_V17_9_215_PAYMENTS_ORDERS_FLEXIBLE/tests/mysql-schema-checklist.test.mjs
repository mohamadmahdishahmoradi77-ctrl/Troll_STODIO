import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');

const source = read('scripts/check-mysql-schema.mjs');
const db = read('db.js');
const rubika = read('rubika-bot.js');
const telegram = read('telegram-bot.js');
const requiredLine = source.match(/const requiredTables = \[(.*?)\];/s)?.[1];
assert.ok(requiredLine, 'MySQL schema checker must declare its required table checklist');
const required = [...requiredLine.matchAll(/'([^']+)'/g)].map(match => match[1]);
const runtimeTables = [...db.matchAll(/CREATE TABLE IF NOT EXISTS\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)/gi)].map(match => match[1]);
const botTables = [...rubika, ...telegram].join('\n').matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_][a-z0-9_]*)/gi);
for (const table of [...runtimeTables, ...[...botTables].map(match => match[1])]) {
  assert.ok(required.includes(table), `MySQL schema checker must verify runtime table ${table}`);
}
assert.equal(new Set(required).size, required.length, 'required table checklist must not contain duplicates');

const columnsBlock = source.match(/const requiredColumns = \{([\s\S]*?)\n\};/)?.[1] || '';
for (const field of [
  'access_level','password_hash','authority','blocked_until','automation_key','pending_key','metadata_json',
  'free_content','file_url','incentive_participations','config_snapshot_json','incentive_reward_grants',
  'admin_permission_profiles','admin_permissions','purchase_order_id','plan_snapshot_json','vip_checkout_key',
  'event_key','version','reward_request_mode','reward_issuance_mode'
]) assert.ok(columnsBlock.includes(field), `checker must validate critical field ${field}`);

assert.ok(source.includes('const requiredIndexes = ['), 'checker must validate required performance/security indexes');
for (const index of [
  'uq_blue_badge_requests_pending_key','uq_blue_badge_grants_automation_key','uq_notifications_event_key',
  'uq_vip_pending_checkout','uq_vip_grant_purchase_order','uq_vip_incentive_participation','uq_badge_incentive_participation',
  'idx_analytics_created_at','idx_orders_analytics_period','idx_incentive_reward_events_period'
]) assert.ok(source.includes(index), `checker must validate index ${index}`);
assert.ok(source.includes('missingColumns'), 'checker must report missing critical columns');
assert.ok(source.includes('missingIndexes'), 'checker must report missing required indexes');
assert.ok(source.includes('charsetIsUtf8mb4'), 'checker must validate utf8mb4 database charset');
assert.ok(source.includes('games.idx_games_search'), 'checker must detect the oversized legacy games index');
console.log(`MySQL schema checklist tests passed: ${required.length} required tables, current feature columns, unique/performance indexes, charset and legacy index checks.`);
