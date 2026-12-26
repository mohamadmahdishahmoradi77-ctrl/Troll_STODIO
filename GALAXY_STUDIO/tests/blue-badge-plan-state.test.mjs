import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('new blue-badge grants cannot be attached to paused or archived plans', () => {
  assert.match(server, /SELECT id FROM blue_badge_plans WHERE id=\? AND status='active'/);
  assert.match(server, /BADGE_PLAN_NOT_ACTIVE/);
});

test('approval rechecks the plan state and request-enabled issuance method inside the transaction', () => {
  assert.match(server, /const current=await tx\.get\("SELECT \* FROM blue_badge_requests WHERE id=\? AND status='pending'"/);
  assert.match(server, /plan=await tx\.get\('SELECT id,name,status,issuance_method,loss_behavior,criteria_json FROM blue_badge_plans WHERE id=\?',\[current\.plan_id\]\)/);
  assert.match(server, /savedSnapshot\.issuance_method\|\|plan\.issuance_method/);
  assert.match(server, /historical&&plan\.status!=='active'/);
  assert.match(server, /if\(status==='approved'&&\(\(!historical&&plan\.status!=='active'\)\|\|!\['request_review','hybrid'\]\.includes\(issuanceMethod\)\)\)throw new Error/);
});

test('request state and badge grant are changed within one transaction', () => {
  const route = server.slice(server.indexOf("app.patch('/api/admin/access/blue-badge-requests/:id'"), server.indexOf("app.get('/api/admin/users'"));
  assert.match(route, /await db\.transaction\(async tx=>/);
  assert.match(route, /UPDATE blue_badge_requests SET status=/);
  assert.match(route, /INSERT INTO blue_badge_grants/);
  assert.match(route, /BADGE_REQUEST_STATE_CONFLICT/);
});
