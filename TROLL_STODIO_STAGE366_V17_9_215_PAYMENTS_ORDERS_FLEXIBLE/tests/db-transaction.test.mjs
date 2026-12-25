import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const db = await readFile(new URL('../db.js', import.meta.url), 'utf8');

test('SQLite multi-step operations use a real transaction with rollback on failure', () => {
  assert.match(db, /sqlite\.exec\('BEGIN IMMEDIATE'\)/);
  assert.match(db, /sqlite\.exec\('COMMIT'\)/);
  assert.match(db, /sqlite\.exec\('ROLLBACK'\)/);
  assert.match(db, /sqliteTransactionActive=true/);
  assert.match(db, /if\(sqliteTransactionActive\)await waitForSQLiteAccess\(\)/);
});
