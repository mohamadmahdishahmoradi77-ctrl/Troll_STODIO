import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');
const admin = await readFile(new URL('../admin.html', import.meta.url), 'utf8');

function route(start, end) {
  const a = server.indexOf(start);
  const b = server.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `route not found: ${start}`);
  return server.slice(a, b);
}

test('owner alone can list users and change roles or sensitive user settings', () => {
  assert.match(server, /app\.get\('\/api\/admin\/users',requireOwner/);
  assert.match(server, /app\.patch\('\/api\/admin\/users\/:id',requireOwner/);
  assert.match(server, /app\.get\('\/api\/admin\/access\/admins',requireOwner/);
  assert.match(server, /app\.put\('\/api\/admin\/access\/admins\/:id\/permissions',requireOwner/);
});

test('pack listing, editing, deletion, and pack-game assignment enforce explicit admin permissions', () => {
  const list = route("app.get('/api/admin/content/:type'", "app.post('/api/admin/content/:type'");
  const save = route("app.post('/api/admin/content/:type'", "app.delete('/api/admin/content/:type/:id'");
  const del = route("app.delete('/api/admin/content/:type/:id'", "app.post('/api/admin/packs/:id/games'");
  const links = route("app.post('/api/admin/packs/:id/games'", "app.get('/api/admin/audit'");
  assert.match(list, /req\.params\.type==='packs'.*hasExplicitAdminPermission\(req\.user\.id,'content:read'\)/s);
  assert.match(save, /hasExplicitAdminPermission\(req\.user\.id,permission\)/);
  assert.match(del, /hasExplicitAdminPermission\(req\.user\.id,'content:delete'\)/);
  assert.match(links, /hasExplicitAdminPermission\(req\.user\.id,'content:edit'\)/);
});

test('owner-only admin permission vocabulary is allowlisted and writes are audited', () => {
  const routeText = route("app.put('/api/admin/access/admins/:id/permissions'", "app.get('/api/admin/access/vip-plans'");
  assert.match(routeText, /const allowed=new Set\(\['content:create','content:read','content:edit','content:delete'/);
  assert.match(routeText, /await db\.transaction/);
  assert.match(routeText, /SET_ADMIN_PERMISSIONS/);
});

test('owner UI contains admin permission management while admin UI does not expose owner-only user management endpoints', () => {
  assert.match(owner, /permissions|مجوز/i);
  assert.match(owner, /\/admin\/access\/admins/);
  assert.doesNotMatch(admin, /fetch\(['"]\/api\/admin\/access\/admins/);
  assert.doesNotMatch(admin, /fetch\(['"]\/api\/admin\/users/);
});
