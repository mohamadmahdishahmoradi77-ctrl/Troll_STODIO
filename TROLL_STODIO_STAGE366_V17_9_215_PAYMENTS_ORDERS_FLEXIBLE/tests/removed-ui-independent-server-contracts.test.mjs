import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('Stage 271 reward request, claim, review and ownership contracts remain enforced server-side', () => {
  for (const fragment of [
    "app.post('/api/incentive-participations/:id/request-reward',requireAuth",
    "app.post('/api/incentive-participations/:id/claim-reward',requireAuth",
    "app.get('/api/admin/access/incentive-reward-requests',requireAdmin",
    "app.post('/api/admin/access/incentive-reward-requests/:id/review',requireAdmin",
    "incentive:requests:review", "vip:manage", "vip:grant", "incentive:manage",
    "WHERE p.id=? AND p.user_id=?"
  ]) assert.ok(server.includes(fragment), `missing server contract: ${fragment}`);
});

test('direct blue-badge grants and revocations are transactional and produce lifecycle events', () => {
  const grantStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants',requireOwner");
  const revokeStart=server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke',requireOwner",grantStart);
  const requestStart=server.indexOf("app.get('/api/admin/access/blue-badge-requests'",revokeStart);
  assert.ok(grantStart>=0 && revokeStart>grantStart && requestStart>revokeStart);
  const grant=server.slice(grantStart,revokeStart), revoke=server.slice(revokeStart,requestStart);
  for (const fragment of ["db.transaction(async tx=>","eventType:'owner_granted'","eventKey:`badge:owner-grant:"]) assert.ok(grant.includes(fragment), `missing grant contract: ${fragment}`);
  for (const fragment of ["eventType:'owner_revoked'","syncIncentiveLedgerGrantStatus(tx,'blue_badge'","eventKey:`badge:owner-revoke:"]) assert.ok(revoke.includes(fragment), `missing revoke contract: ${fragment}`);
});

test('sensitive audit API remains owner-only and persists structured audit metadata', () => {
  assert.ok(server.includes("app.get('/api/admin/audit',requireOwner"));
  assert.ok(server.includes("INSERT INTO audit_logs (id,admin_user_id,action,entity_type,entity_id,metadata)"));
});
