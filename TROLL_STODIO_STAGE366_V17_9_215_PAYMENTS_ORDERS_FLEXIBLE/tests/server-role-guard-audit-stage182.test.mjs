import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('owner-only administration endpoints stay behind requireOwner while VIP grant endpoints use delegated permission', () => {
  const protectedRoutes = [
    "app.get('/api/admin/access/admins',requireOwner",
    "app.put('/api/admin/access/admins/:id/permissions',requireOwner",
    "app.get('/api/admin/access/blue-badge-grants',requireOwner",
    "app.post('/api/admin/access/blue-badge-grants',requireOwner",
    "app.get('/api/admin/users',requireOwner",
    "app.get('/api/admin/backups',requireOwner",
    "app.post('/api/admin/backups/:id/restore',requireOwner",
    "app.get('/api/admin/audit',requireOwner",
    "app.patch('/api/admin/status/:key',requireOwner",
    "app.patch('/api/admin/owner-reports/:id/status',requireOwner",
  ];
  for (const route of protectedRoutes) assert.ok(server.includes(route), `sensitive route guard changed or missing: ${route}`);
});

test('admin role is permission-checked and unknown requireAdmin routes fail closed', () => {
  assert.match(server, /vip:manage/);
  assert.match(server, /vip:grant/);
  assert.match(server, /async function requireAdmin\(req,res,next\)[\s\S]*?adminPermissionForRequest\(req\)[\s\S]*?if\(!permission\|\|!\(await hasAdminPermission\(req\.user\.id,permission\)\)\)return send\(res,403,'ADMIN_PERMISSION_REQUIRED'\)/);
  assert.match(server, /return null;\s*}\s*async function hasAdminPermission/);
});

test('private owner reports scope admin reads and replies to the report creator', () => {
  const listStart = server.indexOf("app.get('/api/admin/owner-reports',requireOwnerOrAdmin");
  const detailStart = server.indexOf("app.get('/api/admin/owner-reports/:id',requireOwnerOrAdmin");
  const replyStart = server.indexOf("app.post('/api/admin/owner-reports/:id/messages',requireOwnerOrAdmin");
  assert.ok(listStart >= 0 && detailStart > listStart && replyStart > detailStart);
  const list = server.slice(listStart, detailStart);
  const detail = server.slice(detailStart, replyStart);
  const reply = server.slice(replyStart, server.indexOf("app.patch('/api/admin/owner-reports/:id/status'", replyStart));
  assert.match(list, /req\.user\.role==='owner'/);
  assert.match(list, /r\.admin_user_id=\?/);
  assert.match(detail, /req\.user\.role!=='owner'&&r\.admin_user_id!==req\.user\.id/);
  assert.match(reply, /req\.user\.role!=='owner'&&r\.admin_user_id!==req\.user\.id/);
});
