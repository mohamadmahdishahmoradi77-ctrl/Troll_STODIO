import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('automatic enrollment is idempotent against a concurrent join and counts only inserted rows',()=>{
  const start=server.indexOf('async function runIncentiveAutomation()');
  const end=server.indexOf("app.get('/api/incentive-plans'",start);
  const body=server.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(body,/ON CONFLICT\(plan_id,user_id\) DO NOTHING/);
  assert.match(body,/const inserted=await db\.transaction\(async tx=>\{/);
  assert.match(body,/await recordIncentiveRewardEvent\(tx,\{participationId:id,eventType:'automatically_enrolled'/);
  assert.match(body,/if\(inserted\)enrolled\+\+/);
});

test('manual join validates persisted criteria and safely returns an existing participation after a race',()=>{
  const start=server.indexOf("app.post('/api/incentive-plans/:id/join'");
  const end=server.indexOf("app.post('/api/incentive-participations/:id/complete'",start);
  const route=server.slice(start,end);
  assert.ok(start>=0&&end>start);
  assert.match(route,/try\{criteria=JSON\.parse\(plan\.criteria_json\|\|'\{\}'\)\}catch\{return send\(res,409,'INCENTIVE_CRITERIA_INVALID'\)\}/);
  assert.match(route,/ON CONFLICT\(plan_id,user_id\) DO NOTHING/);
  assert.match(route,/already_joined:true/);
  assert.match(route,/INCENTIVE_JOIN_CONFLICT/);
});

test('joining remains gated by active status and campaign start/end times',()=>{
  const start=server.indexOf("app.post('/api/incentive-plans/:id/join'");
  const end=server.indexOf("app.post('/api/incentive-participations/:id/complete'",start);
  const route=server.slice(start,end);
  assert.match(route,/status='active' AND \(starts_at IS NULL OR starts_at<=CURRENT_TIMESTAMP\) AND \(ends_at IS NULL OR ends_at>CURRENT_TIMESTAMP\)/);
});
