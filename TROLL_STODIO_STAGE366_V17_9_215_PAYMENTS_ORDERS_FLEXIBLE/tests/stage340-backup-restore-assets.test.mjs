import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  acquireRestoreLock, prepareUploadRestoreStage, swapUploadRestoreStage, rollbackUploadRestore,
  discardUploadRestoreStage, finalizeUploadRestore, clearUploadRestoreJournal,
  recoverPendingUploadRestores, getRestoreCommitMarkerKey
} from '../backup-restore-assets.js';

const data = Buffer.from('restored image bytes');
const asset = { filename: 'cover.webp', size: data.length, sha256: crypto.createHash('sha256').update(data).digest('hex'), data };
function setup(t, { original = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-restore-assets-'));
  const upload = path.join(root, 'uploads');
  const backups = path.join(root, 'backups');
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  if (original) { fs.mkdirSync(upload); fs.writeFileSync(path.join(upload, 'old.webp'), 'old asset'); }
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, upload, backups, id: crypto.randomUUID() };
}

 test('staging writes only verified regular assets and leaves the live uploads directory unchanged', t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
  assert.deepEqual(fs.readFileSync(path.join(stage.stage, 'cover.webp')), data);
  assert.equal(fs.statSync(stage.stage).mode & 0o777, 0o750);
  discardUploadRestoreStage(stage);
  assert.equal(fs.existsSync(stage.stage), false);
});

test('staging rejects traversal names, bad checksums, and duplicate filenames', t => {
  const ctx = setup(t);
  assert.throws(() => prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [{ ...asset, filename: '../escape' }] }), /INVALID_RESTORE_ASSET_NAME/);
  assert.throws(() => prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [{ ...asset, sha256: '0'.repeat(64) }] }), /RESTORE_ASSET_CHECKSUM_MISMATCH/);
  assert.throws(() => prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset, asset] }), /INVALID_RESTORE_ASSET_NAME/);
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
});

test('directory swap and rollback restore the exact previous uploads tree', t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  assert.deepEqual(fs.readFileSync(path.join(ctx.upload, 'cover.webp')), data);
  assert.equal(fs.existsSync(path.join(ctx.upload, 'old.webp')), false);
  assert.equal(fs.existsSync(swapped.rollback), true);
  rollbackUploadRestore(swapped);
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
  assert.equal(fs.existsSync(path.join(ctx.upload, 'cover.webp')), false);
  assert.equal(fs.existsSync(swapped.journal), false);
});

test('finalization keeps the restored tree and removes rollback data', t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  finalizeUploadRestore(swapped);
  assert.deepEqual(fs.readFileSync(path.join(ctx.upload, 'cover.webp')), data);
  assert.equal(fs.existsSync(swapped.rollback), false);
  assert.equal(fs.existsSync(swapped.journal), false);
});

test('swap and rollback also handle an upload directory that did not previously exist', t => {
  const ctx = setup(t, { original: false });
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  assert.deepEqual(fs.readFileSync(path.join(ctx.upload, 'cover.webp')), data);
  rollbackUploadRestore(swapped);
  assert.equal(fs.existsSync(ctx.upload), false);
});

test('startup recovery finalizes when the DB commit marker exists', async t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  const markerKey = getRestoreCommitMarkerKey(ctx.id);
  const deleted = [];
  const result = await recoverPendingUploadRestores({
    uploadDirectory: ctx.upload, backupDirectory: ctx.backups,
    db: { get: async (_sql, params) => params[0] === markerKey ? { value: 'committed' } : null, run: async (_sql, params) => deleted.push(params[0]) }
  });
  assert.deepEqual(result, { checked: 1, rolled_back: 0, finalized: 1 });
  assert.deepEqual(fs.readFileSync(path.join(ctx.upload, 'cover.webp')), data);
  assert.equal(fs.existsSync(swapped.rollback), false);
  assert.equal(fs.existsSync(swapped.journal), false);
  assert.deepEqual(deleted, [markerKey]);
});

test('startup recovery rolls back when the DB commit marker is absent', async t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  const swapped = swapUploadRestoreStage(stage);
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 1, rolled_back: 1, finalized: 0 });
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
  assert.equal(fs.existsSync(path.join(ctx.upload, 'cover.webp')), false);
  assert.equal(fs.existsSync(swapped.journal), false);
});

test('recovery of a prepared but not swapped journal preserves original uploads', async t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  // Simulate process death after journal creation but before either rename.
  const journal = {
    version: 1, backup_id: ctx.id, upload_directory: ctx.upload,
    stage_directory: stage.stage, rollback_directory: stage.rollback,
    had_original: true, state: 'prepared'
  };
  fs.writeFileSync(stage.journal, JSON.stringify(journal), { mode: 0o600 });
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 1, rolled_back: 1, finalized: 0 });
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
  assert.equal(fs.existsSync(stage.stage), false);
});

test('symlinked live uploads roots are rejected before staging', t => {
  const ctx = setup(t, { original: false });
  const outside = path.join(ctx.root, 'outside'); fs.mkdirSync(outside);
  fs.symlinkSync(outside, ctx.upload);
  assert.throws(() => prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] }), /INVALID_LIVE_UPLOAD_DIRECTORY/);
});

test('startup recovery restores the previous tree if the process stopped between the two directory renames', async t => {
  const ctx = setup(t);
  const stage = prepareUploadRestoreStage({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, backupId: ctx.id, assets: [asset] });
  fs.renameSync(ctx.upload, stage.rollback);
  const journal = {
    version: 1, backup_id: ctx.id, upload_directory: ctx.upload,
    stage_directory: stage.stage, rollback_directory: stage.rollback,
    had_original: true, state: 'prepared'
  };
  fs.writeFileSync(stage.journal, JSON.stringify(journal), { mode: 0o600 });
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 1, rolled_back: 1, finalized: 0 });
  assert.equal(fs.readFileSync(path.join(ctx.upload, 'old.webp'), 'utf8'), 'old asset');
  assert.equal(fs.existsSync(stage.stage), false);
});

test('recovery rejects a symlinked journal rather than following it', async t => {
  const ctx = setup(t);
  const journal = path.join(ctx.backups, `restore-journal-${ctx.id}.json`);
  const outside = path.join(ctx.root, 'outside.json');
  fs.writeFileSync(outside, '{}');
  fs.symlinkSync(outside, journal);
  await assert.rejects(() => recoverPendingUploadRestores({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } }), /INVALID_RESTORE_JOURNAL_FILE/);
});


test('restore lock is exclusive across concurrent requests and release is idempotent', t => {
  const ctx = setup(t);
  const lock = acquireRestoreLock(ctx.backups, ctx.id);
  assert.equal(fs.existsSync(lock.file), true);
  assert.throws(() => acquireRestoreLock(ctx.backups, crypto.randomUUID()), /RESTORE_ALREADY_IN_PROGRESS/);
  lock.release();
  lock.release();
  assert.equal(fs.existsSync(lock.file), false);
  const next = acquireRestoreLock(ctx.backups, crypto.randomUUID());
  next.release();
});

test('startup recovery clears an orphaned lock left by a crashed process', async t => {
  const ctx = setup(t);
  const lock = path.join(ctx.backups, 'restore.lock');
  fs.writeFileSync(lock, JSON.stringify({ backup_id: ctx.id, pid: 123 }), { mode: 0o600 });
  const result = await recoverPendingUploadRestores({ uploadDirectory: ctx.upload, backupDirectory: ctx.backups, db: { get: async () => null, run: async () => {} } });
  assert.deepEqual(result, { checked: 0, rolled_back: 0, finalized: 0 });
  assert.equal(fs.existsSync(lock), false);
});
