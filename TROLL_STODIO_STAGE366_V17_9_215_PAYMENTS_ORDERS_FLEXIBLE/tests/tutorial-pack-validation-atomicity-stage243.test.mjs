import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('tutorial pack IDs are validated before any tutorial insert/update in the transaction', () => {
  const start = server.indexOf("app.post('/api/admin/content/:type',requireAdmin");
  const end = server.indexOf('async function deleteContentForAdmin', start);
  assert.ok(start >= 0 && end > start);
  const route = server.slice(start, end);
  const transactionStart = route.indexOf('const operation=await db.transaction(async tx=>');
  const validation = route.indexOf("if(type==='tutorials'&&tutorialPackIds!==null){for(const pid of tutorialPackIds){if(!await tx.get('SELECT id FROM packs WHERE id=?',[pid]))return {error:'PACK_NOT_FOUND',status:404};}}", transactionStart);
  const firstWrite = route.indexOf('await tx.run(`UPDATE ${t} SET', transactionStart);
  const insert = route.indexOf('await tx.run(`INSERT INTO ${t}', transactionStart);
  assert.ok(transactionStart >= 0 && validation > transactionStart);
  assert.ok(firstWrite < 0 || validation < firstWrite, 'validation must precede update');
  assert.ok(insert < 0 || validation < insert, 'validation must precede insert');
});

test('tutorial association changes still preserve old entitlements and insert valid new links', () => {
  const start = server.indexOf("app.post('/api/admin/content/:type',requireAdmin");
  const end = server.indexOf('async function deleteContentForAdmin', start);
  const route = server.slice(start, end);
  assert.match(route, /INSERT INTO pack_content_entitlements \(user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at\) SELECT po\.user_id,'tutorial'/);
  assert.match(route, /INSERT INTO tutorial_packs \(pack_id,tutorial_id\) VALUES \(\?,\?\) ON CONFLICT DO NOTHING/);
});
