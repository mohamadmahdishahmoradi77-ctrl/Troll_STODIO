import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrations = path.join(root, 'migrations');
const read = name => fs.readFileSync(path.join(migrations, name), 'utf8');

test('baseline migrations provide the prerequisite tables for migration 003', () => {
  const files = fs.readdirSync(migrations).filter(name => /^\d+_.*\.sql$/i.test(name));
  for (let n = 1; n <= 9; n++) assert.ok(files.some(name => name.startsWith(String(n).padStart(3, '0') + '_')), `missing migration ${n}`);
  assert.match(read('001_users.sql'), /CREATE TABLE IF NOT EXISTS users/i);
  const base = read('002_user_interactions.sql');
  for (const table of ['favorites', 'tickets', 'notifications', 'ratings', 'reviews', 'user_restrictions', 'user_moderation_events', 'owner_reports', 'owner_report_messages']) {
    assert.match(base, new RegExp(`CREATE TABLE IF NOT EXISTS\\s+${table}\\b`, 'i'), `missing table ${table}`);
  }
  assert.match(read('003_mysql_complete_schema.sql'), /Safe to run after 001\/002/i);
});

test('migration 022 adds user-history pagination indexes idempotently without duplicating equivalent indexes', () => {
  const sql = read('022_user_history_pagination_indexes.sql');
  for (const table of ['orders', 'tickets', 'reviews']) {
    assert.match(sql, new RegExp(`TABLE_NAME='${table}'`, 'i'), `missing ${table} index inspection`);
    assert.match(sql, new RegExp(`CREATE INDEX idx_${table}_user_created ON ${table}\\(user_id,created_at\\)`, 'i'), `missing ${table} composite index`);
  }
  assert.match(sql, /information_schema\.STATISTICS/i);
  assert.match(sql, /SEQ_IN_INDEX=1 AND COLUMN_NAME='user_id'/i);
  assert.match(sql, /SEQ_IN_INDEX=2 AND COLUMN_NAME='created_at'/i);
});
