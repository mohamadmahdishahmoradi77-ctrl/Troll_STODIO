import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const migration002 = await readFile(new URL('../migrations/002_user_interactions.sql', import.meta.url), 'utf8');
const migration003 = await readFile(new URL('../migrations/003_mysql_complete_schema.sql', import.meta.url), 'utf8');
const migration004 = await readFile(new URL('../migrations/004_performance_indexes.sql', import.meta.url), 'utf8');
const migration020 = await readFile(new URL('../migrations/020_pack_checkout_lookup_index.sql', import.meta.url), 'utf8');

test('history endpoints remain bounded and use stable descending timestamp pagination', () => {
  assert.match(server, /SELECT id,user_id,item_type,item_id,item_name,amount,status,gateway,ref_id,paid_at,approved_at,created_at,updated_at,delivery_status,delivery_code,delivery_channel,delivery_requested_at,delivery_reviewed_at FROM orders WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/);
  assert.match(server, /SELECT \* FROM tickets WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/);
  assert.match(server, /SELECT \* FROM reviews WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/);
  assert.match(server, /function pageParams\(req,defaultLimit=24,maxLimit=100\)/);
});

test('query audit exposes missing composite indexes without guessing a production index migration', () => {
  assert.match(migration003, /INDEX idx_orders_user\(user_id\)/);
  assert.match(migration004, /idx_tickets_user_updated ON tickets\(user_id,updated_at\)/);
  assert.doesNotMatch(migration002, /INDEX[^\n]*\(user_id,created_at\)/);
  assert.match(migration020, /idx_orders_pack_checkout ON orders\(user_id,item_type,item_id,status,created_at\)/);
});
