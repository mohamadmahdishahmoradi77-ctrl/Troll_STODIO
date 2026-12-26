import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('Stage 271 reward request, claim, review and ownership contracts remain enforced server-side', () => {
  assert.match(server,/app\\.post\\('\\/api\\/incentive-participations\\/:id\\/request-reward',requireAuth/);
  assert.match(server,/app\\.post\\('\\/api\\/incentive-participations\\/:id\\/claim-reward',requireAuth/);
  assert.match(server,/app\\.get\\('\\/api\\/admin\\/access\\/incentive-reward-requests',requireAdmin/);
  assert.match(server,/app\\.post\\('\\/api\\/admin\\/access\\/incentive-reward-requests\\/:id\\/review',requireAdmin/);
  assert.match(server,/incentive:requests:review/);
  assert.match(server,/vip:manage/);
  assert.match(server,/vip:grant/);
  assert.match(server,/incentive:manage/);
  assert.match(server,/WHERE p\\.id=\\? AND p\\.user_id=\\?/);
});

test('direct blue-badge grants and revocations are transactional and produce lifecycle events', () => {
  const grantStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants',requireOwner");
  const revokeStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke',requireOwner",grantStart);
  const requestStart=server.indexOf("app.get('/api/admin/access/blue-badge-requests'",revokeStart);
  assert.ok(grantStart>=0 && revokeStart>grantStart && requestStart>revokeStart);
  const grant=server.slice(grantStart,revokeStart), revoke=server.slice(revokeStart,requestStart);
  assert.match(grant,/db\\.transaction\\(async tx=>/);
  assert.match(grant,/eventType:'owner_granted'/);
  assert.match(grant,/eventKey:`badge:owner-grant:/);
  assert.match(revoke,/eventType:'owner_revoked'/);
  assert.match(revoke,/syncIncentiveLedgerGrantStatus\\(tx,'blue_badge'/);
  assert.match(revoke,/eventKey:`badge:owner-revoke:/);
});

test('sensitive audit API remains owner-only and persists structured audit metadata', () => {
  assert.match(server,/app\\.get\\('\\/api\\/admin\\/audit',requireOwner/);
  assert.match(server,/INSERT INTO audit_logs \\(id,admin_user_id,action,entity_type,entity_id,metadata\\)/);
});
