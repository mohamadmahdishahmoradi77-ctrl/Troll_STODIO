import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('owner-only sections are hidden from admins in the UI', () => {
  assert.match(html, /const adminTabs=\['games','packs','news','tutorials','freeContent','tickets','ownerReports'\]/);
  assert.match(html, /if\(role==='admin'&&!adminTabs\.includes\(adminTab\)\)\{adminTab='games';\}/);
  assert.match(html, /Only content creation.*|FINAL OWNER\/ADMIN PERMISSIONS/s);
});

test('existing content edit/delete require separately granted admin permissions', () => {
  assert.match(server, /String\(b\.id\|\|''\)\.trim\(\)&&!\(await hasAdminPermission\(req\.user\.id,'content:edit'\)\)/);
  assert.match(server, /app\.delete\('\/api\/admin\/content\/:type\/:id',requireAdmin/);
  assert.match(server, /allowAdminPermission:true/);
  assert.match(server, /content:delete/);
});

test('admin account management, orders, moderation, reviews, backups and system controls are owner-only', () => {
  for (const route of [
    "app.get('/api/admin/users',requireOwner",
    "app.patch('/api/admin/users/:id',requireOwner",
    "app.get('/api/admin/orders',requireOwner",
    "app.get('/api/admin/moderation/users',requireOwner",
    "app.get('/api/admin/reviews',requireOwner",
    "app.get('/api/admin/backups',requireOwner",
    "app.get('/api/admin/status',requireOwner",
    "app.get('/api/analytics/summary',requireOwner"
  ]) assert.ok(server.includes(route), `missing owner-only guard: ${route}`);
});

test('admins retain content creation, image upload and ticket response endpoints', () => {
  assert.match(server, /app\.post\('\/api\/admin\/content\/:type',requireAdmin/);
  assert.match(server, /app\.post\('\/api\/admin\/images\/upload',requireAdmin/);
  assert.match(server, /app\.post\('\/api\/admin\/tickets\/:id\/messages',requireAdmin/);
  assert.match(server, /app\.get\('\/api\/admin\/tickets',requireAdmin/);
});
