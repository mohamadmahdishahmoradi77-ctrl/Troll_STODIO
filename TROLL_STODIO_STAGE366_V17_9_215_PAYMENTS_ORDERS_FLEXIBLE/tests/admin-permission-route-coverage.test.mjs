import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('every requireAdmin route is covered by the request-to-permission mapper', () => {
  const routes = [...server.matchAll(/app\.(?:get|post|put|patch|delete)\('([^']+)',requireAdmin/g)].map(m => m[1]);
  assert.ok(routes.length > 0, 'at least one requireAdmin route must be present');
  const mapperStart = server.indexOf('function adminPermissionForRequest');
  const mapperEnd = server.indexOf('async function hasAdminPermission', mapperStart);
  assert.ok(mapperStart >= 0 && mapperEnd > mapperStart, 'permission mapper must exist');
  const mapper = server.slice(mapperStart, mapperEnd);
  for (const route of routes) {
    const covered = route === '/api/admin/images/upload'
      || route === '/api/admin/incentive-plans'
      || /^\/api\/admin\/incentive-plans\/[^/]+$/.test(route)
      || route === '/api/admin/access/incentive-plans'
      || /^\/api\/admin\/access\/incentive-plans\/[^/]+$/.test(route)
      || route === '/api/admin/access/incentive-participations'
      || route === '/api/admin/access/incentive-images'
      || route === '/api/admin/access/vip-plans'
      || /^\/api\/admin\/access\/vip-plans\/[^/]+$/.test(route)
      || route === '/api/admin/access/vip-grants'
      || /^\/api\/admin\/access\/vip-grants\/[^/]+\/revoke$/.test(route)
      || route === '/api/admin/access/incentive-reward-requests'
      || /^\/api\/admin\/access\/incentive-reward-requests\/[^/]+\/review$/.test(route)
      || route === '/api/admin/images'
      || /^\/api\/admin\/games\/[^/]+\/downloads(?:\/[^/]+)?$/.test(route)
      || /^\/api\/admin\/packs\/[^/]+\/games$/.test(route)
      || route === '/api/admin/free-content'
      || /^\/api\/admin\/free-content\/[^/]+$/.test(route)
      || route === '/api/admin/tickets'
      || /^\/api\/admin\/tickets\/[^/]+(?:\/messages)?$/.test(route)
      || /^\/api\/admin\/content\/[^/]+$/.test(route)
      || /^\/api\/admin\/content\/[^/]+\/[^/]+$/.test(route);
    assert.ok(covered, `route is not covered by an explicit permission mapping: ${route}`);
  }
  for (const permission of ['content:create','content:read','content:edit','content:delete','images:read','images:upload','tickets:read','tickets:reply','tickets:manage','incentive:requests:review','incentive:manage','vip:manage','vip:grant','club:orders:read']) {
    assert.ok(mapper.includes(permission), `permission missing from mapper: ${permission}`);
  }
});
