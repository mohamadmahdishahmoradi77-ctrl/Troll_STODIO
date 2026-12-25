import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../db.js', import.meta.url), 'utf8');

test('MySQL creates tables, applies compatibility columns, then creates schema indexes', () => {
  const tableFunction = source.indexOf('async function ensureMysqlSchema()');
  const tableLoop = source.indexOf('for(const statement of tableStatements) await pool.query(statement);', tableFunction);
  const migrationList = source.indexOf('const migrations = [', tableLoop);
  const migrationLoop = source.indexOf('for(const q of migrations)', migrationList);
  const deferredIndexCall = source.indexOf('await ensureMysqlIndexes(deferredSchemaIndexes);', migrationLoop);
  assert.ok(tableFunction >= 0, 'table-schema initializer exists');
  assert.ok(tableLoop > tableFunction, 'table creation loop exists');
  assert.ok(migrationList > tableLoop, 'compatibility migrations are declared after table creation');
  assert.ok(migrationLoop > migrationList, 'compatibility migrations execute');
  assert.ok(deferredIndexCall > migrationLoop, 'deferred indexes execute after compatibility migrations');
  assert.ok(source.includes('const indexStatements = statements'), 'index statements are separated from table statements');
  assert.ok(source.includes(".filter(s=>/^CREATE INDEX IF NOT EXISTS\\b/i.test(s))"), 'only index DDL is deferred');
});
