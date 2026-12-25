import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const start = server.indexOf('function adminPermissionForRequest(req){');
const end = server.indexOf('async function hasAdminPermission', start);
assert.ok(start >= 0 && end > start, 'admin permission mapper must exist');
const mapper = server.slice(start, end);

test('free-content list and detail admin route maps to content:read', () => {
  assert.ok(mapper.includes("if(p==='/api/admin/free-content' || /^\\/api\\/admin\\/free-content\\/[^/]+$/.test(p)) return m==='GET'?'content:read'"));
});

test('free-content create and edit methods map to separate permissions', () => {
  assert.match(mapper, /m==='POST'\?\(String\(req\.body\?\.id\|\|''\)\.trim\(\)\?'content:edit':'content:create'\):m==='PATCH'\|\|m==='PUT'\?'content:edit':'content:delete'/);
});

test('unknown admin routes fail closed in requireAdmin', () => {
  const authStart = server.indexOf('async function requireAdmin');
  const authEnd = server.indexOf('async function requireOwner', authStart);
  const auth = server.slice(authStart, authEnd);
  assert.match(auth, /if\(!permission\|\|!\(await hasAdminPermission\(req\.user\.id,permission\)\)\)return send\(res,403,'ADMIN_PERMISSION_REQUIRED'\)/);
});

test('free-content route handlers all use requireAdmin middleware', () => {
  for (const route of [
    "app.get('/api/admin/free-content',requireAdmin",
    "app.post('/api/admin/free-content',requireAdmin",
    "app.patch('/api/admin/free-content/:id',requireAdmin",
    "app.delete('/api/admin/free-content/:id',requireAdmin",
  ]) assert.ok(server.includes(route), `missing protected route ${route}`);
});
