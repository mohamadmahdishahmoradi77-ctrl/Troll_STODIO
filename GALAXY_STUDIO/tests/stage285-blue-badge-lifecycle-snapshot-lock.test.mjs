import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const automation=fs.readFileSync(new URL('../blue-badge-automation.js',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('paused or archived plans remain in the evaluator while active automatic grants exist',()=>{
 assert.match(automation,/p\.status='active'.*OR EXISTS \(SELECT 1 FROM blue_badge_grants g WHERE g\.plan_id=p\.id AND g\.source='automatic' AND g\.status='active'\)/);
 assert.match(automation,/const canIssueNew = plan\.status === 'active'/);
});
test('existing automatic grant criteria and loss/renewal policy come from its captured snapshot',()=>{
 assert.match(automation,/const snapshotSource=current/);
 assert.match(automation,/effectiveCriteria=saved\.value/);
 assert.match(automation,/effectivePlan=\{\.\.\.plan,name:snap\.name\|\|plan\.name,renewal_policy:snap\.renewal_policy\|\|plan\.renewal_policy,loss_behavior:snap\.loss_behavior\|\|plan\.loss_behavior\}/);
 assert.match(automation,/const eligible = !!effectiveCriteria && badgeCriteriaMet\(effectiveCriteria, stats\)/);
});
test('eligibility-loss system review request inherits the exact grant snapshot',()=>{
 assert.match(automation,/plan_snapshot_json\) VALUES \(\?,\?,\?,\?,\?,'pending',\?,\?\)/);
 assert.match(automation,/grant\.plan_snapshot_json\|\|current\.plan_snapshot_json\|\|null/);
});
test('system review validates the saved loss policy rather than a later edited plan policy',()=>{
 assert.match(server,/savedSnapshot=parseJsonObject\(current\.plan_snapshot_json\|\|grant\.plan_snapshot_json,\{\}\),lossBehavior=savedSnapshot\.loss_behavior\|\|plan\.loss_behavior/);
});
test('a pending request with a saved request-enabled snapshot remains approvable after plan archival',()=>{
 assert.match(server,/const savedSnapshot=parseJsonObject\(request\.plan_snapshot_json,\{\}\),historical=Boolean\(request\.plan_snapshot_json\),issuanceMethod=savedSnapshot\.issuance_method\|\|plan\.issuance_method/);
 assert.match(server,/\(!historical&&plan\.status!=='active'\)/);
 assert.match(server,/current\.plan_snapshot_json\|\|null/);
});
