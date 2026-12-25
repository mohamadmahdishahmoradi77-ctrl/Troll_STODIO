import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('every admin API route except the explicit credential login has a server-side auth/role guard', () => {
  const routes = [];
  for (const line of server.split('\n')) {
    const m = line.match(/app\.(get|post|put|patch|delete)\(['"](\/api\/admin[^'"]*)['"],([^\n]*)/);
    if (m) routes.push({ method: m[1].toUpperCase(), path: m[2], line });
  }
  assert.ok(routes.length >= 45, `unexpectedly few admin routes found: ${routes.length}`);
  const unguarded = routes.filter(r => r.path === '/api/admin/login'
    ? !r.line.includes('loginLimiter') || !r.line.includes("role IN ('admin','owner')")
    : !/(requireAuth|requireAdmin|requireOwner|requireOwnerOrAdmin)/.test(r.line));
  assert.deepEqual(unguarded.map(r => `${r.method} ${r.path}`), []);
});

test('owner reports are role-guarded and report status mutation remains owner-only', () => {
  assert.ok(server.includes("app.get('/api/admin/owner-reports',requireOwnerOrAdmin"));
  assert.ok(server.includes("app.post('/api/admin/owner-reports',requireOwnerOrAdmin"));
  assert.ok(server.includes("app.get('/api/admin/owner-reports/:id',requireOwnerOrAdmin"));
  assert.ok(server.includes("app.post('/api/admin/owner-reports/:id/messages',requireOwnerOrAdmin"));
  assert.ok(server.includes("app.patch('/api/admin/owner-reports/:id/status',requireOwner"));
});
