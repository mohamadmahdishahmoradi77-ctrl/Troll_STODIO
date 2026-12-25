import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const migration018 = await readFile(new URL('../migrations/018_pack_ownership_and_private_downloads.sql', import.meta.url), 'utf8');
const migration019 = await readFile(new URL('../migrations/019_pack_content_entitlements.sql', import.meta.url), 'utf8');

function section(start, end) {
  const a = server.indexOf(start);
  const b = server.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `section not found: ${start}`);
  return server.slice(a, b);
}

test('game association edits snapshot old pack owners into durable game entitlements before removing links', () => {
  const content = section("if(type==='games'&&gamePackIds!==null)", "}else if(type==='games'&&packId!==undefined)");
  assert.ok(content.indexOf('INSERT INTO pack_content_entitlements') < content.indexOf('DELETE FROM pack_games'));
  assert.match(content, /SELECT po\.user_id,'game',\?,po\.pack_id,po\.payment_order_id/);
  assert.match(content, /ON CONFLICT DO NOTHING/);
});

test('tutorial association edits preserve old pack owners before replacing tutorial-pack relations', () => {
  const content = section("if(type==='tutorials'&&tutorialPackIds!==null)", "if(type==='games'&&gamePackIds!==null)");
  assert.ok(content.indexOf('INSERT INTO pack_content_entitlements') < content.indexOf('DELETE FROM tutorial_packs'));
  assert.match(content, /SELECT po\.user_id,'tutorial',\?,po\.pack_id,po\.payment_order_id/);
  assert.match(content, /ON CONFLICT DO NOTHING/);
});

test('pack deletion archives metadata instead of physically deleting purchase history', () => {
  const content = section("if(type==='packs')", "if(type==='tutorials')await tx.run('DELETE FROM tutorial_packs");
  assert.match(content, /UPDATE packs SET status='deleted'/);
  assert.doesNotMatch(content, /DELETE FROM packs/);
});

test('upgrade migration backfills legacy paid pack orders and entitlement keys prevent duplicate grants', () => {
  assert.match(migration018, /INSERT IGNORE INTO pack_ownership/);
  assert.match(migration018, /status IN \('paid','completed'\)/);
  assert.match(migration019, /PRIMARY KEY \(user_id, content_type, content_id, source_pack_id\)/);
  assert.match(migration019, /PRIMARY KEY \(user_id, content_type, content_id, source_pack_id\)/);
  assert.match(server, /INSERT INTO pack_content_entitlements[^;]+ON CONFLICT DO NOTHING/s);
});
