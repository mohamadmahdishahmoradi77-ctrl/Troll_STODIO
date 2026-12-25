import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveBackupFilePath } from '../backup-path.js';

 test('backup path resolver accepts only a regular backup file inside private backups directory', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-path-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'backups');
  fs.mkdirSync(dir, { mode: 0o700 });
  const filename = 'backup-2026-10-22T15-38-12-345Z.json';
  const file = path.join(dir, filename);
  fs.writeFileSync(file, '{}', { mode: 0o600 });
  assert.equal(resolveBackupFilePath(dir, { filename, path: file }), file);
  const zipName = 'backup-2026-10-22T15-38-12-345Z.zip';
  const zipFile = path.join(dir, zipName);
  fs.writeFileSync(zipFile, 'zip', { mode: 0o600 });
  assert.equal(resolveBackupFilePath(dir, { filename: zipName, path: zipFile }), zipFile);
  assert.equal(resolveBackupFilePath(dir, { filename, path: path.join(root, 'secret.json') }), file, 'stale absolute DB paths must not break backups after a cPanel app-directory move');
  assert.equal(resolveBackupFilePath(dir, { filename: '../secret.json', path: path.join(root, 'secret.json') }), null);
  assert.equal(resolveBackupFilePath(dir, { filename: 'backup-invalid.tar', path: file }), null);
 });

test('backup path resolver rejects symbolic links', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-backup-symlink-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'backups');
  fs.mkdirSync(dir);
  const filename = 'backup-2026-10-22T15-38-12-345Z.json';
  const target = path.join(root, 'outside.json');
  fs.writeFileSync(target, '{}');
  const link = path.join(dir, filename);
  try { fs.symlinkSync(target, link); } catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return; throw error; }
  assert.equal(resolveBackupFilePath(dir, { filename, path: link }), null);
});
