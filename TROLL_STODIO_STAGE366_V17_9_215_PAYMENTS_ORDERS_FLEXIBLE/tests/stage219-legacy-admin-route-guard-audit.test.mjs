import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const adminHtml = await readFile(new URL('../admin.html', import.meta.url), 'utf8');
const ownerHtml = await readFile(new URL('../owner.html', import.meta.url), 'utf8');

function adminRouteRegistrations(source) {
  const rows = [];
  const re = /app\.(get|post|put|patch|delete)\(\s*(['"])(\/api\/admin[^'"]*)\2\s*,/g;
  for (const m of source.matchAll(re)) {
    const start = m.index + m[0].length;
    const tail = source.slice(start, Math.min(source.length, start + 240));
    const firstHandlerBoundary = tail.search(/(?:async\s*)?\([^)]*\)\s*=>|function\s*\(/);
    const middleware = firstHandlerBoundary < 0 ? tail : tail.slice(0, firstHandlerBoundary);
    rows.push({ method: m[1].toUpperCase(), route: m[3], middleware });
  }
  return rows;
}

test('legacy admin API routes are guarded; only the explicit login route may omit an authenticated-role middleware', () => {
  const routes = adminRouteRegistrations(server);
  assert.ok(routes.length >= 50, `expected broad route coverage, found ${routes.length}`);
  const unguarded = routes.filter(r => r.route !== '/api/admin/login' && !/require(?:Auth|Admin|Owner|OwnerOrAdmin)\b/.test(r.middleware));
  assert.deepEqual(unguarded, [], `unguarded administrative routes: ${JSON.stringify(unguarded)}`);
  const login = routes.find(r => r.route === '/api/admin/login');
  assert.ok(login, 'dedicated admin login route must remain present');
  assert.match(login.middleware, /loginLimiter/);
});

test('legacy admin and owner pages rely on API authorization rather than claiming client-side UI as a security boundary', () => {
  assert.match(server, /async function requireAdmin\(req,res,next\)/);
  assert.match(server, /async function requireOwner\(req,res,next\)/);
  assert.match(server, /if\(req\.user\.role!=='owner'\)return send\(res,403,'OWNER_ONLY'\)/);
  assert.ok(/admin\.html/.test(server) && /owner\.html/.test(server));
  // The pages may hide controls for usability, but sensitive authorization must be enforced server-side.
  assert.match(adminHtml, /api\('\/admin/);
  assert.match(ownerHtml, /api\('\/admin/);
});
