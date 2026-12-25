import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const schema = await readFile(new URL('../db.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/010_vip_badges_admin_permissions.sql', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('VIP, badge and admin permission storage is declared in runtime schema and migration', () => {
  for (const table of ['admin_permission_profiles','admin_permissions','vip_plans','vip_grants','blue_badge_plans','blue_badge_grants','blue_badge_requests']) {
    assert.match(schema, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
    assert.match(migration, new RegExp(`CREATE TABLE IF NOT EXISTS ${table}\\b`));
  }
});
test('owner controls sensitive settings while VIP grants use explicit owner-assigned permissions', () => {
  for (const route of [
    "app.put('/api/admin/access/admins/:id/permissions',requireOwner",
    "app.post('/api/admin/access/vip-grants',requireAdmin",
    "app.post('/api/admin/access/blue-badge-grants',requireOwner",
    "app.patch('/api/admin/access/blue-badge-requests/:id',requireOwner"
  ]) assert.ok(server.includes(route), `missing owner guard: ${route}`);
  assert.match(server, /SET_ADMIN_PERMISSIONS/);
  assert.match(server, /GRANT_VIP/);
  assert.match(server, /GRANT_BLUE_BADGE/);
});
test('access controls reuse the existing admin tab and component structure', () => {
  assert.ok(html.includes('data-admin-tab=\"vip\"'));
  assert.ok(html.includes('data-admin-tab=\"blueBadge\"'));
  assert.ok(html.includes('data-admin-tab=\"permissions\"'));
  assert.ok(html.includes('data-account-tab=\"verification\"'));
  assert.ok(html.includes('data-gt-badge-request'));
  assert.match(html, /const adminTabs=\['games','packs','news','tutorials','freeContent','tickets','ownerReports'\]/);
  assert.match(html, /Fine-grained admin permissions are reflected in the existing owner\/admin UI/);
});
