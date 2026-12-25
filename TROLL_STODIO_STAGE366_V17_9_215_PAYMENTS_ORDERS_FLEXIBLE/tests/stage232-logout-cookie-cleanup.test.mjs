import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('logout revokes the session and clears auth cookies exactly once', () => {
  const start = server.indexOf("app.post('/api/auth/logout'");
  const end = server.indexOf("app.get('/api/auth/me'", start);
  assert.ok(start >= 0 && end > start, 'logout route exists');
  const route = server.slice(start, end);
  assert.match(route, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP/);
  assert.equal((route.match(/clearAuthCookies\(res\)/g) || []).length, 1);
});
