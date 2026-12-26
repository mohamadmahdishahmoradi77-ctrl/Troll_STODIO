import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('CSRF Origin validation compares full origin rather than hostname only', () => {
  const start = server.indexOf('function csrfOriginIsSameOrigin(req)');
  const end = server.indexOf("app.use('/api',(req,res,next)=>", start);
  assert.ok(start >= 0 && end > start, 'CSRF origin validator and middleware must exist');
  const fn = server.slice(start, end);
  assert.match(fn, /parsed\.origin===expected/);
  assert.match(fn, /parsed\.protocol/);
  assert.match(fn, /parsed\.username\|\|parsed\.password/);
  assert.match(fn, /parsed\.pathname!==['"]\/['"]/);
  assert.match(fn, /process\.env\.APP_URL/);
});

test('unsafe API requests reject cross-site fetches and validate CSRF double-submit cookie', () => {
  const start = server.indexOf("app.use('/api',(req,res,next)=>{\n const unsafe=");
  const end = server.indexOf('async function sessionUser(req)', start);
  assert.ok(start >= 0 && end > start, 'API CSRF middleware must exist');
  const middleware = server.slice(start, end);
  assert.match(middleware, /GET','HEAD','OPTIONS/);
  assert.match(middleware, /sec-fetch-site/);
  assert.match(middleware, /CSRF_ORIGIN_REJECTED/);
  assert.match(middleware, /CSRF_TOKEN_REQUIRED/);
  assert.match(middleware, /CSRF_TOKEN_INVALID/);
  assert.match(middleware, /crypto\.timingSafeEqual/);
});

test('session cookie remains HttpOnly and SameSite=Lax; CSRF cookie is readable by the client', () => {
  assert.match(server, /const COOKIE_SESSION_NAME='gt_session'/);
  assert.match(server, /const session=`\$\{COOKIE_SESSION_NAME\}=\$\{encodeURIComponent\(token\)\}; \$\{attrs\}; HttpOnly; Max-Age=604800`/);
  assert.match(server, /const CSRF_COOKIE_NAME='gt_csrf'/);
  assert.match(server, /const csrfCookie=`\$\{CSRF_COOKIE_NAME\}=\$\{encodeURIComponent\(csrf\)\}; \$\{attrs\}; Max-Age=604800`/);
  assert.match(server, /SameSite=Lax/);
  assert.match(server, /Secure/);
});
