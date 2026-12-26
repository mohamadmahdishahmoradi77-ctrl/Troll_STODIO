import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('manual blue-badge grants reject blocked or inactive accounts consistently with VIP grants', () => {
  const badgeStart = server.indexOf("app.post('/api/admin/access/blue-badge-grants',requireOwner");
  const badgeEnd = server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke'", badgeStart);
  const vipStart = server.indexOf("app.post('/api/admin/access/vip-grants',requireAdmin");
  const vipEnd = server.indexOf("app.post('/api/admin/access/vip-grants/:id/revoke'", vipStart);
  assert.ok(badgeStart >= 0 && badgeEnd > badgeStart && vipStart >= 0 && vipEnd > vipStart);
  const badge = server.slice(badgeStart, badgeEnd), vip = server.slice(vipStart, vipEnd);
  assert.match(badge, /SELECT id,role,status FROM users WHERE id=\?/);
  assert.match(badge, /if\(user\.status!=='active'\)return send\(res,409,'USER_NOT_ACTIVE'\)/);
  assert.match(vip, /if\(user\.status!=='active'\)return send\(res,409,'USER_NOT_ACTIVE'\)/);
});

test('manual blue-badge grants remain owner-only and protect the owner account', () => {
  const start = server.indexOf("app.post('/api/admin/access/blue-badge-grants',requireOwner");
  const end = server.indexOf("app.post('/api/admin/access/blue-badge-grants/:id/revoke'", start);
  const route = server.slice(start, end);
  assert.match(route, /user\.role==='owner'/);
  assert.match(route, /issued_by/);
});
