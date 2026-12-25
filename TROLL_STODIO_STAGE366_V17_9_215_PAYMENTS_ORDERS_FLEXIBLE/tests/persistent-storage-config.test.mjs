import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const cpanel = await readFile(new URL('../CPANEL_DEPLOYMENT.md', import.meta.url), 'utf8');

test('uploads and backups support explicit persistent paths outside the code directory', () => {
  assert.match(server, /const UPLOAD_DIR=path\.resolve\(process\.env\.UPLOAD_DIR\|\|path\.join\(ROOT,'uploads'\)\)/);
  assert.match(server, /const BACKUP_DIR=path\.resolve\(process\.env\.BACKUP_DIR\|\|path\.join\(ROOT,'backups'\)\)/);
  assert.match(server, /express\.static\(UPLOAD_DIR/);
  assert.match(server, /destination:[\s\S]{0,100}UPLOAD_DIR/);
  assert.match(server, /const dir=BACKUP_DIR/);
  assert.match(server, /resolveBackupFilePath\(BACKUP_DIR,b\)/);
});

test('cPanel documentation warns to keep backups outside the public document root', () => {
  assert.match(cpanel, /UPLOAD_DIR=\/home\/ACCOUNT\/gametroll-data\/uploads/);
  assert.match(cpanel, /BACKUP_DIR=\/home\/ACCOUNT\/gametroll-data\/backups/);
  assert.match(cpanel, /نباید داخل Document Root عمومی باشند/);
  assert.match(cpanel, /فایل‌های پولی، آرشیو بازی و فایل‌های خصوصی دانلود را در آن قرار ندهید/);
});
