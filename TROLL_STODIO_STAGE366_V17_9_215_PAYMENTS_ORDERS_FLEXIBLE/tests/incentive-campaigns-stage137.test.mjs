import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('marking an incentive reward delivered also informs the participating user',()=>{
  const start=server.indexOf("app.patch('/api/admin/access/incentive-participations/:id'");
  const end=server.indexOf("app.get('/api/blue-badge/plans'",start);
  const route=server.slice(start,end);
  assert.ok(start>=0 && end>start,'owner participation review route exists');
  assert.match(route,/reward_status='issued'/);
  assert.match(route,/queueNotification\(tx,\{userId:current\.user_id,type:'incentive',title:'پاداش طرح تشویقی تحویل شد'/);
  assert.match(route,/MARK_INCENTIVE_REWARD_DELIVERED/);
});
