import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const deliveryTests = await readFile(new URL('./download-delivery-model.test.mjs', import.meta.url), 'utf8');

test('paid pack media remains fail-closed unless an authorized private delivery route exists', () => {
  assert.match(server, /delete out\.link;delete out\.download_url;delete out\.delivery_url/);
  assert.match(server, /res\.json\(\{owned,pack_id:packId,delivery_url:null\}\)/);
  assert.match(server, /app\.get\('\/api\/games\/:id\/downloads\/:downloadId',requireAuth/);
  assert.match(server, /app\.get\('\/api\/free-content\/:slug\/download',requireAuth/);
  assert.doesNotMatch(server, /app\.(?:get|post)\(['"]\/api\/packs\/:id\/download/);
  assert.match(deliveryTests, /does not return stored delivery URLs/);
});

test('orders alone are not treated as proof that a downloadable file is privately stored', () => {
  assert.match(server, /async function ownsGame\(userId,gameId\)/);
  assert.match(server, /async function ownsPack\(userId,packId\)/);
  assert.match(server, /delivery_url:null/);
  // A purchase check without a private storage key/path and streaming endpoint is not a complete delivery system.
  assert.doesNotMatch(server, /res\.download\(.*(?:game|pack).*link/i);
});
