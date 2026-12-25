import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');
test('automatic-start campaigns do not reject users just because they have not met completion criteria yet',()=>{
  const start=server.indexOf("app.post('/api/incentive-plans/:id/join'");
  const end=server.indexOf("app.post('/api/incentive-participations/:id/complete'",start);
  const route=server.slice(start,end);
  assert.ok(start>=0 && end>start,'join route exists');
  assert.match(route,/Automatic-start campaigns can enroll users before criteria are met/);
  assert.doesNotMatch(route,/INCENTIVE_CRITERIA_NOT_MET/);
  assert.match(server,/if\(plan\.start_mode==='automatic'\)/,'scheduler still handles automatic enrollment');
});
test('manual completion still rejects automatic-verification plans',()=>{
  assert.match(server,/if\(p\.verification_mode==='automatic'\)return \{automatic:true\}/);
  assert.match(server,/if\(outcome\.automatic\)return send\(res,409,'AUTOMATIC_COMPLETION_ONLY'\)/);
});
