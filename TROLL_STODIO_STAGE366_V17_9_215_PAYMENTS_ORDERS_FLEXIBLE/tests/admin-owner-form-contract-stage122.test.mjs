import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const admin = fs.readFileSync(path.join(root, 'admin.html'), 'utf8');
const owner = fs.readFileSync(path.join(root, 'owner.html'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.js'), 'utf8');

test('admin content editor keeps create/edit/delete permission checks and server API routes aligned', () => {
  assert.match(admin, /if\(!can\(editing\?'content:edit':'content:create'\)\)/);
  assert.match(admin, /api\('\/admin\/content\/'\+activeTab/);
  assert.match(admin, /api\('\/admin\/content\/'\+activeTab\+'\/'\+encodeURIComponent\(row\.id\),\{method:'DELETE'/);
  assert.match(server, /app\.post\('\/api\/admin\/content\/:type',requireAdmin/);
  assert.match(server, /app\.delete\('\/api\/admin\/content\/:type\/:id',requireAdmin/);
});

test('admin owner-report creation and replies use the implemented message endpoints', () => {
  assert.match(admin, /id==='ownerReportCreateForm'[\s\S]*?api\('\/admin\/owner-reports',\{method:'POST'/);
  assert.match(admin, /id==='ownerReportReplyForm'[\s\S]*?api\('\/admin\/owner-reports\/'\+encodeURIComponent\(id\)\+'\/messages',\{method:'POST'/);
  assert.match(server, /app\.post\('\/api\/admin\/owner-reports',requireOwnerOrAdmin/);
  assert.match(server, /app\.post\('\/api\/admin\/owner-reports\/:id\/messages',requireOwnerOrAdmin/);
});

test('owner VIP and badge forms are wired to owner-only server routes', () => {
  for (const id of ['vipPlanForm','vipGrantForm','badgePlanForm','badgeGrantForm']) assert.ok(owner.includes("$('#"+id+"').addEventListener('submit'"), id+' submit listener missing');
  for (const route of ['/admin/access/vip-plans','/admin/access/vip-grants','/admin/access/blue-badge-plans','/admin/access/blue-badge-grants']) assert.ok(owner.includes("api('"+route+"'"), route+' client request missing');
  for (const route of ['/api/admin/access/vip-plans','/api/admin/access/vip-grants','/api/admin/access/blue-badge-plans','/api/admin/access/blue-badge-grants']) assert.ok(server.includes(route), route+' server route missing');
  assert.match(server, /app\.post\('\/api\/admin\/access\/vip-plans',requireAdmin/);
  assert.match(server, /app\.post\('\/api\/admin\/access\/blue-badge-plans',requireOwner/);
});
