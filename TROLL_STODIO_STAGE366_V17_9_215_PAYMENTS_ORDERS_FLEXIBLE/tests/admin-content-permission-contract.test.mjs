import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
function section(startText, endText) {
  const start = server.indexOf(startText);
  const end = server.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, `could not locate ${startText}`);
  return server.slice(start, end);
}

test('Rubika/admin draft creation requires content:create permission for admin role', () => {
  const body = section('async function createDraftContentForAdmin', 'async function updateContentDraftForAdmin');
  assert.match(body, /admin\.role==='admin'&&!\(await hasAdminPermission\(admin\.id,'content:create'\)\)/);
});

test('draft editing checks content:edit and has no undefined options reference', () => {
  const body = section('async function updateContentDraftForAdmin', 'async function publishDraftContentForAdmin');
  assert.match(body, /admin\.role==='admin'&&await hasAdminPermission\(admin\.id,'content:edit'\)/);
  assert.doesNotMatch(body, /options\./);
  assert.doesNotMatch(body, /hasAdminPermission\(admin\.id,'content:delete'\)/);
});

test('admin draft publishing requires content:create and ownership of the draft', () => {
  const body = section('async function publishDraftContentForAdmin', "app.get('/api/admin/content/:type'");
  assert.match(body, /admin\.role==='admin'&&!\(await hasAdminPermission\(admin\.id,'content:create'\)\)/);
  assert.match(body, /item\.created_by!==admin\.id/);
});
