import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/014_incentive_grant_source_links.sql',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('VIP and badge grant tables have nullable durable participation links with unique indexes',()=>{
 for(const table of ['vip_grants','blue_badge_grants'])assert.match(db,new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([^;]*incentive_participation_id VARCHAR\\(191\\) NULL`));
 assert.match(db,/uq_vip_incentive_participation/);assert.match(db,/uq_badge_incentive_participation/);
});
test('existing MySQL, PostgreSQL, and SQLite schemas receive compatibility columns/indexes',()=>{
 assert.match(db,/ALTER TABLE vip_grants ADD COLUMN incentive_participation_id VARCHAR\(191\) NULL/);
 assert.match(db,/ALTER TABLE vip_grants ADD COLUMN IF NOT EXISTS incentive_participation_id/);
 assert.match(db,/table_info\(\$\{table\}\).*incentive_participation_id/s);
 assert.match(migration,/CREATE UNIQUE INDEX uq_vip_incentive_participation/);
});
test('durable links support transactional automatic VIP and badge reward issuance',()=>{
 assert.match(server,/async function issueAutomaticIncentiveReward\(participationId/);
 assert.match(server,/return db\.transaction\(async tx => \{/);
 assert.match(server,/INSERT INTO vip_grants \(id,user_id,plan_id,incentive_participation_id/);
 assert.match(server,/INSERT INTO blue_badge_grants \(id,user_id,plan_id,incentive_participation_id/);
 assert.match(server,/INSERT INTO incentive_reward_grants \(id,participation_id,reward_kind,grant_id,status,detail_json\)/);
});
