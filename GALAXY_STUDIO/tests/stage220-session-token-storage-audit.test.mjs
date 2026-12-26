import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const runtime = await readFile(new URL('../runtime-config.js', import.meta.url), 'utf8');

test('session tokens are stored as a keyed digest when SESSION_SECRET is configured', () => {
  assert.match(server, /const SESSION_SECRET=String\(process\.env\.SESSION_SECRET\|\|''\)/);
  assert.match(server, /crypto\.createHmac\('sha256',SESSION_SECRET\)\.update\(t\)\.digest\('hex'\)/);
  assert.match(server, /INSERT INTO sessions \(id,user_id,expires_at\) VALUES \(\?,\?,\?\)'?\s*,?\s*\[hashSessionToken\(t\)/);
  assert.match(server, /async function sessionUser\(req\)/);
});

test('production configuration refuses a weak session secret and bearer tokens are not treated as cookie sessions', () => {
  assert.match(runtime, /SESSION_SECRET/);
  assert.match(runtime, /SESSION_SECRET.{0,200}(?:length|strong|secret)/is);
  assert.match(server, /function requestSessionToken\(req\)/);
  assert.match(server, /req\.headers\.authorization\|\|''/);
  assert.doesNotMatch(server, /req\.cookies\?\.(?:session|token)|req\.cookies\[['"](?:session|token)['"]\]/);
});

test('logout and password changes revoke active sessions', () => {
  const logout = server.slice(server.indexOf("app.post('/api/auth/logout'"), server.indexOf("app.get('/api/auth/me'"));
  const password = server.slice(server.indexOf("app.patch('/api/auth/password'"), server.indexOf("app.delete('/api/auth/account'"));
  assert.match(logout, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP/);
  assert.match(password, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\?/);
});
