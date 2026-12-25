import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [db, server] = await Promise.all([
  readFile(new URL('../db.js', import.meta.url), 'utf8'),
  readFile(new URL('../server.js', import.meta.url), 'utf8'),
]);

test('backup and restore table allowlist covers every runtime-created application table', () => {
  const runtimeTables = new Set([...db.matchAll(/CREATE TABLE IF NOT EXISTS\s+[`"]?([A-Za-z_][A-Za-z0-9_]*)/gi)].map(match => match[1]));
  const declaration = server.match(/const BACKUP_TABLES=\[(.*?)\];/s);
  assert.ok(declaration, 'BACKUP_TABLES declaration must exist');
  const backupTables = new Set([...declaration[1].matchAll(/'([^']+)'/g)].map(match => match[1]));
  const missing = [...runtimeTables].filter(table => !backupTables.has(table));
  assert.deepEqual(missing, [], 'every runtime table must be included in both backup and restore');
});

test('free-content records and their private file references are included in backup and restore', () => {
  const declaration = server.match(/const BACKUP_TABLES=\[(.*?)\];/s)?.[1] || '';
  assert.match(declaration, /'free_content'/);
  const backupStart = server.indexOf('async function createBackupSnapshot');
  const backupEnd = server.indexOf("app.post('/api/admin/backups'", backupStart);
  const helper = server.slice(backupStart, backupEnd);
  assert.match(helper, /for\(const t of BACKUP_TABLES\)data\.tables\[t\]=serializeBackupRows\(await tx\.all/);
  const restoreStart = server.indexOf("app.post('/api/admin/backups/:id/restore'");
  const restoreEnd = server.indexOf('const paymentStarter', restoreStart);
  const restore = server.slice(restoreStart, restoreEnd);
  assert.match(restore, /for\(const t of BACKUP_TABLES\)\{if\(t==='backups'\|\|!Object\.prototype\.hasOwnProperty\.call\(data\.tables,t\)\)continue/);
});


test('legacy backups missing free_content preserve current free-content rows instead of wiping them', () => {
  assert.match(server, /if\(!Object\.prototype\.hasOwnProperty\.call\(data\.tables,'free_content'\)\)data\.tables\.free_content=await db\.all\('SELECT \* FROM free_content'\)/);
});
