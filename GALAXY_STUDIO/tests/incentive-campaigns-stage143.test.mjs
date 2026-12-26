import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/015_incentive_reward_configuration.sql',import.meta.url),'utf8');
test('incentive plans persist optional reward configuration across supported database initialization paths',()=>{
 assert.match(db,/incentive_plans \([^;]*reward_config_json TEXT/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN IF NOT EXISTS reward_config_json TEXT NULL/);
 assert.match(db,/table_info\(incentive_plans\)/);
 assert.match(db,/ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL/);
 assert.match(migration,/ALTER TABLE incentive_plans ADD COLUMN reward_config_json TEXT NULL/);
});
test('VIP and badge reward plans require owner role and active matching plan configuration',()=>{
 assert.match(server,/rewardType=\['custom','vip','blue_badge','xp_coins'\]/);
 assert.match(server,/OWNER_ONLY_REWARD_CONFIGURATION/);
 assert.match(server,/INCENTIVE_REWARD_CONFIG_REQUIRED/);
 assert.match(server,/INCENTIVE_VIP_PLAN_NOT_ACTIVE/);
 assert.match(server,/INCENTIVE_BADGE_PLAN_NOT_ACTIVE/);
 assert.match(server,/reward_config_json/);
});
test('stage143 reward configuration remains validated after stage144 grant integration',()=>{
 assert.match(server,/INCENTIVE_REWARD_CONFIG_REQUIRED/);
 assert.match(server,/reward_config_json/);
});
