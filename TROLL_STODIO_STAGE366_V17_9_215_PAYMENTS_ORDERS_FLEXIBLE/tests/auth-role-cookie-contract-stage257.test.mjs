import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const registerStart = server.indexOf("app.post('/api/auth/register'");
const loginStart = server.indexOf("app.post('/api/auth/login'", registerStart);
const logoutStart = server.indexOf("app.post('/api/auth/logout'", loginStart);
assert.ok(registerStart >= 0 && loginStart > registerStart && logoutStart > loginStart);
const register = server.slice(registerStart, loginStart);
const login = server.slice(loginStart, logoutStart);

test('public registration never accepts or persists caller-supplied roles', () => {
  assert.match(register, /INSERT INTO users \(id,username,email,password_hash\) VALUES/);
  assert.doesNotMatch(register, /req\.body\??\.role|body\.role|role\s*=/);
  assert.doesNotMatch(register, /admin|owner/);
});

test('cookie-mode login omits bearer token from JSON response', () => {
  assert.match(login, /req\.get\('x-gt-auth-mode'\)==='cookie'\?\{\}:\{token:t\}/);
  assert.match(login, /setAuthCookies\(res,t,csrf\)/);
});

test('session cookie is HttpOnly and SameSite Lax, with Secure on production or HTTPS', () => {
  assert.match(server, /function cookieSecurityAttributes\(\)\{return `Path=\/; SameSite=Lax/);
  assert.ok(server.includes("process.env.NODE_ENV==='production'||String(process.env.APP_URL||'').startsWith('https://')"));
  assert.match(server, /\$\{attrs\}; HttpOnly; Max-Age=604800/);
});

test('password reset and password change revoke active sessions', () => {
  assert.match(server, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\? AND revoked_at IS NULL/);
  assert.match(server, /used_at IS NULL AND expires_at>CURRENT_TIMESTAMP/);
  assert.match(server, /changed!==1/);
});
