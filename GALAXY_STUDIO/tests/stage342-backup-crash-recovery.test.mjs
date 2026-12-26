import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import {
  acquireRestoreLock, prepareUploadRestoreStage, swapUploadRestoreStage,
  recoverPendingUploadRestores, rollbackUploadRestore
} from '../backup-restore-assets.js';

const payload = Buffer.from('new image');
const asset = { filename: 'new.webp', size: payload.length, sha256: crypto.createHash('sha256').update(payload).digest('hex'), data: payload };
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-crash-fixture-'));
  const uploads = path.join(root, 'uploads');
  const backups = path.join(root, 'backups');
  fs.mkdirSync(uploads); fs.mkdirSync(backups, { mode: 0o700 });
  fs.writeFileSync(path.join(uploads, 'old.webp'), 'old image');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, uploads, backups, id: crypto.randomUUID() };
}

const childProgram = `
import { prepareUploadRestoreStage, swapUploadRestoreStage, acquireRestoreLock } from './backup-restore-assets.js';
import crypto from 'node:crypto';
const [uploads, backups, id] = process.argv.slice(1);
const data = Buffer.from('new image');
const lock = acquireRestoreLock(backups, id);
const stage = prepareUploadRestoreStage({ uploadDirectory: uploads, backupDirectory: backups, backupId: id, assets: [{ filename:'new.webp', size:data.length, sha256:crypto.createHash('sha256').update(data).digest('hex'), data }] });
swapUploadRestoreStage(stage);
process.exit(0);
`;

test('subprocess crash after uploads swap is recovered by rolling back when DB marker is absent', async t => {
  const ctx = fixture(t);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childProgram, ctx.uploads, ctx.backups, ctx.id], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(fs.existsSync(path.join(ctx.uploads, 'new.webp')), true);
  assert.equal(fs.existsSync(path.join(ctx.uploads, 'old.webp')), false);
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 1, rolled_back: 1, finalized: 0 });
  assert.equal(fs.readFileSync(path.join(ctx.uploads, 'old.webp'), 'utf8'), 'old image');
  assert.equal(fs.existsSync(path.join(ctx.uploads, 'new.webp')), false);
});

test('subprocess crash after uploads swap is finalized when DB commit marker exists', async t => {
  const ctx = fixture(t);
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childProgram, ctx.uploads, ctx.backups, ctx.id], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  const result = await recoverPendingUploadRestores({
    uploadDirectory: ctx.uploads, backupDirectory: ctx.backups,
    db: { get: async () => ({ value: 'committed' }), run: async () => {} }
  });
  assert.deepEqual(result, { checked: 1, rolled_back: 0, finalized: 1 });
  assert.equal(fs.readFileSync(path.join(ctx.uploads, 'new.webp'), 'utf8'), 'new image');
  assert.equal(fs.existsSync(path.join(ctx.uploads, 'old.webp')), false);
});

test('injected second-rename failure restores old uploads and clears journal', t => {
  const ctx = fixture(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const originalRename = fs.renameSync;
  let calls = 0;
  fs.renameSync = function(from, to) {
    calls += 1;
    if (calls === 2) { const error = new Error('simulated rename failure'); error.code = 'EIO'; throw error; }
    return originalRename.call(this, from, to);
  };
  try { assert.throws(() => swapUploadRestoreStage(stage), /simulated rename failure/); }
  finally { fs.renameSync = originalRename; }
  assert.equal(fs.readFileSync(path.join(ctx.uploads, 'old.webp'), 'utf8'), 'old image');
  assert.equal(fs.existsSync(path.join(ctx.uploads, 'new.webp')), false);
  assert.equal(fs.existsSync(stage.journal), false);
  assert.equal(fs.existsSync(stage.stage), false);
});

test('injected staging write failure leaves live uploads untouched and removes partial stage', t => {
  const ctx = fixture(t);
  const originalWrite = fs.writeFileSync;
  fs.writeFileSync = function(target, ...args) {
    if (typeof target === 'number') { const error = new Error('simulated disk full'); error.code = 'ENOSPC'; throw error; }
    return originalWrite.call(this, target, ...args);
  };
  try {
    assert.throws(() => prepareUploadRestoreStage({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] }), /simulated disk full/);
  } finally { fs.writeFileSync = originalWrite; }
  assert.equal(fs.readFileSync(path.join(ctx.uploads, 'old.webp'), 'utf8'), 'old image');
  assert.equal(fs.existsSync(path.join(path.dirname(ctx.uploads), `.gametroll-uploads-stage-${ctx.id}`)), false);
});

test('crashed restore lock is exclusive until startup recovery clears it', async t => {
  const ctx = fixture(t);
  const childCode = `import { acquireRestoreLock } from './backup-restore-assets.js'; const lock=acquireRestoreLock(process.argv[1],process.argv[2]); process.exit(0);`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', childCode, ctx.backups, ctx.id], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.throws(() => acquireRestoreLock(ctx.backups, crypto.randomUUID()), /RESTORE_ALREADY_IN_PROGRESS/);
  await recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  const next = acquireRestoreLock(ctx.backups, crypto.randomUUID());
  next.release();
});

test('rollback refuses to discard a new tree if the previous rollback directory disappeared', t => {
  const ctx = fixture(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  fs.rmSync(swapped.rollback, { recursive: true, force: true });
  assert.throws(() => rollbackUploadRestore(swapped), /RESTORE_ROLLBACK_DIRECTORY_MISSING/);
  assert.equal(fs.readFileSync(path.join(ctx.uploads, 'new.webp'), 'utf8'), 'new image');
  assert.equal(fs.existsSync(swapped.journal), true);
});


test('startup removes orphan staging directories but refuses to delete orphan rollback directories', async t => {
  const ctx = fixture(t);
  const orphanStage = path.join(ctx.root, `.gametroll-uploads-stage-${crypto.randomUUID()}`);
  fs.mkdirSync(orphanStage); fs.writeFileSync(path.join(orphanStage, 'partial'), 'partial');
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 0, rolled_back: 0, finalized: 0 });
  assert.equal(fs.existsSync(orphanStage), false);
  const orphanRollback = path.join(ctx.root, `.gametroll-uploads-rollback-${crypto.randomUUID()}`);
  fs.mkdirSync(orphanRollback); fs.writeFileSync(path.join(orphanRollback, 'old.webp'), 'only copy');
  await assert.rejects(() => recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } }), /ORPHANED_RESTORE_ROLLBACK_REQUIRES_MANUAL_RECOVERY/);
  assert.equal(fs.readFileSync(path.join(orphanRollback, 'old.webp'), 'utf8'), 'only copy');
});

test('startup does not clear a lock while another process is actively restoring', async t => {
  const ctx = fixture(t);
  const childCode = `import { acquireRestoreLock } from './backup-restore-assets.js'; const lock=acquireRestoreLock(process.argv[1],process.argv[2]); console.log('ready'); setTimeout(()=>lock.release(),10000);`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', childCode, ctx.backups, ctx.id], { cwd: path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('error', reject); });
  await assert.rejects(() => recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } }), /RESTORE_ALREADY_IN_PROGRESS/);
  child.kill('SIGKILL');
  await new Promise(resolve => child.once('exit', resolve));
  await recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.equal(fs.existsSync(path.join(ctx.backups, 'restore.lock')), false);
});

test('startup removes interrupted temporary journal writes when no rollback directory exists', async t => {
  const ctx = fixture(t);
  const id = crypto.randomUUID();
  const tempJournal = path.join(ctx.backups, `restore-journal-${id}.json.tmp-${crypto.randomUUID()}`);
  const orphanStage = path.join(ctx.root, `.gametroll-uploads-stage-${id}`);
  fs.mkdirSync(orphanStage); fs.writeFileSync(tempJournal, '{partial');
  await recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.equal(fs.existsSync(tempJournal), false);
  assert.equal(fs.existsSync(orphanStage), false);
});

test('malformed restore lock is preserved and blocks startup recovery', async t => {
  const ctx = fixture(t);
  const lock = path.join(ctx.backups, 'restore.lock');
  fs.writeFileSync(lock, '{broken', { mode: 0o600 });
  await assert.rejects(() => recoverPendingUploadRestores({ uploadDirectory: ctx.uploads, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } }), /INVALID_RESTORE_LOCK_FILE/);
  assert.equal(fs.existsSync(lock), true);
});
