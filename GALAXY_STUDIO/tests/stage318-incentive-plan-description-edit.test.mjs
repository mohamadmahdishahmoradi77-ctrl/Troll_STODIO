import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const start=server.indexOf("app.patch('/api/admin/access/incentive-plans/:id',requireAdmin");
const end=server.indexOf("app.post('/api/admin/access/incentive-automation/run'",start);
const route=server.slice(start,end);

test('editing an incentive plan description does not assign an undeclared variable',()=>{
 assert.match(route,/if\(req\.body\?\.description!==undefined\)\{updates\.push\('description=\?'\)/);
 assert.doesNotMatch(route,/configurationChanged/);
});

test('description remains part of the configuration lock after participation begins',()=>{
 assert.match(route,/const configKeys=\['title','description','start_mode','verification_mode','request_mode','issuance_mode','reward_description','criteria','image_id'\]/);
 assert.ok(route.includes("if(changing){const count=Number((await db.get('SELECT COUNT(*) count FROM incentive_participations WHERE plan_id=?'"));
 assert.match(route,/PLAN_HAS_PARTICIPANTS_CONFIG_LOCKED/);
});

test('description edits remain included in the parameterized SQL update',()=>{
 assert.match(route,/updates\.push\('description=\?'\);values\.push\(clean\(req\.body\.description,3000\)\.trim\(\)\|\|null\)/);
 assert.match(route,/UPDATE incentive_plans SET '\+updates\.join\(','\)/);
});
