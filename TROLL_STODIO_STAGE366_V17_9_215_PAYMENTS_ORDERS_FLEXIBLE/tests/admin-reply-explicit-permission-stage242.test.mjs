import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');

test('unconfigured admins can read tickets but cannot reply until owner grants tickets:reply', () => {
  assert.match(server, /DEFAULT_ADMIN_PERMISSIONS = new Set\(\['content:read','tickets:read'\]\)/);
  assert.doesNotMatch(server, /DEFAULT_ADMIN_PERMISSIONS = new Set\(\[[^\]]*'tickets:reply'/);
  assert.match(server, /m==='POST'&&p\.endsWith\('\/messages'\)\?'tickets:reply'/);
  assert.match(server, /if\(!permission\|\|!\(await hasAdminPermission\(req\.user\.id,permission\)\)\)return send\(res,403,'ADMIN_PERMISSION_REQUIRED'\)/);
});

test('owner permission UI still exposes an explicit ticket-reply grant', () => {
  assert.match(owner, /tickets:reply/);
});
