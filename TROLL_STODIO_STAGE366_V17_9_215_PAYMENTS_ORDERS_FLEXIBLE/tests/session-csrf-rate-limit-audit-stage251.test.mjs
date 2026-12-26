import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const accountDeletion = await readFile(new URL('../account-deletion.js', import.meta.url), 'utf8');
const runtime = await readFile(new URL('../runtime-config.js', import.meta.url), 'utf8');
const files = {};
for (const name of ['index.html','account.html','admin.html','owner.html']) files[name] = await readFile(new URL('../'+name, import.meta.url), 'utf8');

test('login and admin login have dedicated throttling in addition to the API limiter', () => {
  assert.match(server, /windowMs:15\*60\*1000,max:10/);
  assert.match(server, /windowMs:60\*1000,max:180/);
  assert.match(server, /app\.post\('\/api\/auth\/login',loginLimiter/);
  assert.match(server, /app\.post\('\/api\/auth\/register',loginLimiter/);
  assert.match(server, /app\.post\('\/api\/admin\/login',loginLimiter/);
});

test('session secret is required/validated in production and session tokens are stored as HMAC digests', () => {
  assert.match(runtime, /SESSION_SECRET/);
  assert.match(runtime, /production/i);
  assert.match(server, /crypto\.createHmac\('sha256',SESSION_SECRET\)\.update\(t\)\.digest\('hex'\)/);
  assert.match(server, /INSERT INTO sessions \(id,user_id,expires_at\) VALUES \(\?,\?,\?\)',\[hashSessionToken\(t\)/);
});

test('all four browser workspaces use same-origin credentials and send CSRF header in cookie mode', () => {
  for (const [name, source] of Object.entries(files)) {
    assert.match(source, /gt_csrf/, `${name} should read CSRF cookie`);
    assert.match(source, /X-CSRF-Token/, `${name} should send CSRF header`);
    assert.match(source, /credentials:[^,}]{0,80}same-origin/, `${name} should use same-origin credentials`);
  }
});

test('logout, password change and account deletion revoke sessions', () => {
  const logout = server.slice(server.indexOf("app.post('/api/auth/logout'"), server.indexOf("app.get('/api/auth/me'"));
  const password = server.slice(server.indexOf("app.patch('/api/auth/password'"), server.indexOf("app.delete('/api/auth/account'"));
  const deletion = server.slice(server.indexOf("app.delete('/api/auth/account'"), server.indexOf("app.post('/api/auth/forgot'"));
  assert.match(logout, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP/);
  assert.match(password, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\?/);
  assert.match(accountDeletion, /UPDATE sessions SET revoked_at=CURRENT_TIMESTAMP WHERE user_id=\?/);
});

test('CSRF middleware requires a double-submit token for cookie-authenticated mutations and uses constant-time comparison', () => {
  const start = server.indexOf("app.use('/api',(req,res,next)=>{\n const unsafe=");
  const end = server.indexOf('async function sessionUser(req)', start);
  const middleware = server.slice(start, end);
  assert.match(middleware, /CSRF_TOKEN_REQUIRED/);
  assert.match(middleware, /CSRF_TOKEN_INVALID/);
  assert.match(middleware, /crypto\.timingSafeEqual/);
  assert.match(middleware, /csrfOriginIsSameOrigin\(req\)/);
});
