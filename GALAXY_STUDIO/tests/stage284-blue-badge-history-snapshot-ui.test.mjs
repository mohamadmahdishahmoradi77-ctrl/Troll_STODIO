import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');

test('account request history returns the saved plan snapshot and historical name',()=>{
 assert.match(server,/SELECT r\.id,r\.plan_id,r\.grant_id,r\.status,r\.request_note,r\.review_note,r\.plan_snapshot_json/);
 assert.match(server,/row\.plan_snapshot=parseJsonObject\(row\.plan_snapshot_json,\{\}\)/);
 assert.match(server,/row\.plan_name=row\.plan_snapshot\.name\|\|row\.plan_name/);
});
test('account grant history returns the saved plan snapshot and historical name',()=>{
 assert.match(server,/SELECT g\.id,g\.plan_id,g\.request_id,g\.incentive_participation_id,g\.source,g\.status,g\.starts_at,g\.expires_at,g\.eligibility_lost_at,g\.plan_snapshot_json/);
 assert.match(server,/row\.plan_snapshot=parseJsonObject\(row\.plan_snapshot_json,\{\}\)/);
});
test('account verification UI shows the captured version and criteria for requests and grants',()=>{
 assert.match(account,/g\.plan_snapshot\?\.plan_version/);
 assert.match(account,/r\.plan_snapshot\?\.plan_version/);
 assert.match(account,/Snapshot v/);
});
test('owner request and grant views show historical plan snapshots',()=>{
 assert.match(server,/grant\.plan_snapshot=parseJsonObject\(grant\.plan_snapshot_json,\{\}\)/);
 assert.match(server,/row\.plan_snapshot=parseJsonObject\(row\.plan_snapshot_json,\{\}\)/);
 assert.match(owner,/g\.plan_snapshot\?\.plan_version/);
 assert.match(owner,/r\.plan_snapshot\?\.plan_version/);
});
