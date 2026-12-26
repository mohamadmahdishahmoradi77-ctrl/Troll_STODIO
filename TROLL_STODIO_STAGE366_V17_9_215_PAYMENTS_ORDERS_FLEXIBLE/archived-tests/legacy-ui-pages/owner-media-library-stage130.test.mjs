import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const owner = await readFile(new URL('../owner.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
test('owner console exposes the real uploaded-media listing and search', () => {
  assert.match(owner, /data-tab="media"/);
  assert.match(owner, /id="section-media"/);
  assert.match(owner, /async function loadMedia\(\)/);
  assert.match(owner, /\/admin\/images\?q=/);
  assert.match(owner, /id="searchMedia"/);
});
test('owner media delete control is connected to the owner-only media API', () => {
  assert.match(owner, /data-delete-media=/);
  assert.match(owner, /admin\/images\/\x27\+encodeURIComponent\(b\.dataset\.deleteMedia\)/);
  assert.match(server, /app\.delete\('\/api\/admin\/images\/:id',requireOwner/);
});
test('owner media actions ask for confirmation and show action errors', () => {
  assert.match(owner, /Permanently delete this uploaded media file\?/);
  assert.match(owner, /catch\(x\)\{if\(b\.dataset\.downloadBackup\)b\.textContent='Try again';const message=x\.message==='INCENTIVE_REWARD_LIMIT_REACHED'/);
  assert.match(owner, /status\(message,true\)/);
});

test('admin media listing respects images:read permission while owner remains unrestricted', () => {
  assert.match(server, /app\.get\('\/api\/admin\/images',requireAdmin,async\(req,res\)=>\{if\(req\.user\.role==='admin'&&!\(await hasAdminPermission\(req\.user\.id,'images:read'\)\)\)return send\(res,403,'PERMISSION_DENIED'\)/);
});
