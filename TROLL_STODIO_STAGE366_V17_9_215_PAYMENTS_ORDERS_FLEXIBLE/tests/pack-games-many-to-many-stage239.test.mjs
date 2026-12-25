import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const start = server.indexOf("app.post('/api/admin/packs/:id/games'");
const end = server.indexOf("app.get('/api/admin/audit'", start);
assert.ok(start >= 0 && end > start, 'pack-to-games management route must exist');
const route = server.slice(start, end);

test('removing a game from one pack preserves the legacy pointer to another pack membership', () => {
  assert.match(route, /SELECT pg2\.pack_id FROM pack_games pg2 WHERE pg2\.game_id=\? AND pg2\.pack_id<>\? ORDER BY pg2\.pack_id LIMIT 1/);
  assert.doesNotMatch(route, /UPDATE games SET pack=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND pack=\?/);
});

test('set-pack-games route does not delete a game membership from every other pack', () => {
  assert.match(route, /DELETE FROM pack_games WHERE pack_id=\?/);
  assert.doesNotMatch(route, /DELETE FROM pack_games WHERE game_id=\?/);
  assert.match(route, /INSERT INTO pack_games \(pack_id,game_id\) VALUES \(\?,\?\) ON CONFLICT DO NOTHING/);
});

test('removed paid-pack links preserve already-earned content entitlements', () => {
  assert.match(route, /INSERT INTO pack_content_entitlements \(user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at\) SELECT po\.user_id,'game',\?,po\.pack_id,po\.payment_order_id,CURRENT_TIMESTAMP FROM pack_ownership po WHERE po\.pack_id=\? ON CONFLICT DO NOTHING/);
});
