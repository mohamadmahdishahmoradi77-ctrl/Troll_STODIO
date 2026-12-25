import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const db = await readFile(new URL('../db.js', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/020_pack_checkout_lookup_index.sql', import.meta.url), 'utf8');
const docs = await readFile(new URL('../CPANEL_DEPLOYMENT.md', import.meta.url), 'utf8');
test('runtime schema indexes the exact order fields used by pack checkout lookups', () => {
 assert.match(db, /idx_orders_pack_checkout ON orders\(user_id,item_type,item_id,status,created_at\)/);
});
test('MySQL migration creates the checkout index idempotently and deployment docs list it', () => {
 assert.match(migration, /information_schema\.statistics/);
 assert.match(migration, /CREATE INDEX idx_orders_pack_checkout ON orders\(user_id,item_type,item_id,status,created_at\)/);
 assert.match(docs, /migrations\/020_pack_checkout_lookup_index\.sql/);
});
