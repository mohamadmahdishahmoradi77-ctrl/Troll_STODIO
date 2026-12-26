import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { sha256Hex } from './backup-archive.js';

const BACKUP_ID = /^[A-Za-z0-9-]{8,80}$/;
const JOURNAL_PREFIX = 'restore-journal-';

function safeId(id) {
  if (typeof id !== 'string' || !BACKUP_ID.test(id)) throw new Error('INVALID_RESTORE_BACKUP_ID');
  return id;
}

function fsyncDirectory(directory) {
  try { const fd = fs.openSync(directory, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } } catch {}
}

function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  const temp = `${file}.tmp-${crypto.randomUUID()}`;
  let fd;
  try {
    fd = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(fd, JSON.stringify(value));
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = null;
    fs.renameSync(temp, file);
    fsyncDirectory(dir)
  } catch (error) {
    if (fd !== undefined && fd !== null) try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}

function pathExists(target) { try { fs.lstatSync(target); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }

function removeDirectory(target, expectedParent) {
  if (!target || path.dirname(path.resolve(target)) !== path.resolve(expectedParent)) throw new Error('RESTORE_PATH_OUTSIDE_PARENT');
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('RESTORE_DIRECTORY_NOT_REGULAR');
    fs.rmSync(target, { recursive: true, force: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function journalPaths(uploadDirectory, backupDirectory, backupId) {
  const id = safeId(backupId);
  const parent = path.dirname(path.resolve(uploadDirectory));
  const upload = path.resolve(uploadDirectory);
  if (path.dirname(upload) !== parent) throw new Error('INVALID_UPLOAD_DIRECTORY');
  return {
    id,
    parent,
    upload,
    stage: path.join(parent, `.gametroll-uploads-stage-${id}`),
    rollback: path.join(parent, `.gametroll-uploads-rollback-${id}`),
    journal: path.join(path.resolve(backupDirectory), `${JOURNAL_PREFIX}${id}.json`),
    markerKey: `__gametroll_restore_commit__:${id}`
  };
}


/** Cross-process exclusive restore lock; a crashed process leaves a lock recovered at startup. */
export function acquireRestoreLock(backupDirectory, backupId) {
  const id = safeId(backupId);
  const root = path.resolve(backupDirectory);
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('INVALID_BACKUP_DIRECTORY');
  const file = path.join(root, 'restore.lock');
  let fd;
  try {
    fd = fs.openSync(file, 'wx', 0o600);
    fs.writeFileSync(fd, JSON.stringify({ backup_id: id, pid: process.pid, started_at: new Date().toISOString() }));
    fs.fsyncSync(fd);
    fsyncDirectory(root);
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
    if (error.code === 'EEXIST') throw new Error('RESTORE_ALREADY_IN_PROGRESS');
    try { fs.unlinkSync(file); } catch {}
    throw error;
  }
  let released = false;
  return {
    file,
    release() {
      if (released) return;
      released = true;
      try { fs.closeSync(fd); } catch {}
      try { fs.unlinkSync(file); fsyncDirectory(root); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  };
}

/** Write and verify every bundle asset into a private sibling staging directory. */
export function prepareUploadRestoreStage({ uploadDirectory, backupDirectory, backupId, assets }) {
  if (!Array.isArray(assets)) throw new TypeError('INVALID_RESTORE_ASSETS');
  const paths = journalPaths(uploadDirectory, backupDirectory, backupId);
  fs.mkdirSync(paths.parent, { recursive: true });
  fs.mkdirSync(path.dirname(paths.journal), { recursive: true, mode: 0o700 });
  const backupRootStat = fs.lstatSync(path.dirname(paths.journal));
  if (!backupRootStat.isDirectory() || backupRootStat.isSymbolicLink()) throw new Error('INVALID_BACKUP_DIRECTORY');
  try { fs.chmodSync(path.dirname(paths.journal), 0o700); } catch {}
  const liveStat = (() => { try { return fs.lstatSync(paths.upload); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } })();
  if (liveStat && (!liveStat.isDirectory() || liveStat.isSymbolicLink())) throw new Error('INVALID_LIVE_UPLOAD_DIRECTORY');
  if (pathExists(paths.stage) || pathExists(paths.rollback) || pathExists(paths.journal)) throw new Error('RESTORE_ALREADY_IN_PROGRESS');

  fs.mkdirSync(paths.stage, { mode: 0o750 });
  try {
    const seen = new Set();
    for (const asset of assets) {
      if (!asset || typeof asset.filename !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.filename) || asset.filename.includes('..') || seen.has(asset.filename)) {
        throw new Error('INVALID_RESTORE_ASSET_NAME');
      }
      seen.add(asset.filename);
      const data = Buffer.isBuffer(asset.data) ? asset.data : null;
      if (!data || data.length !== asset.size || sha256Hex(data) !== asset.sha256) throw new Error('RESTORE_ASSET_CHECKSUM_MISMATCH');
      const target = path.join(paths.stage, asset.filename);
      const fd = fs.openSync(target, 'wx', 0o640);
      try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    }
    fsyncDirectory(paths.stage)
    return { ...paths, hadOriginal: Boolean(liveStat), state: 'staged' };
  } catch (error) {
    removeDirectory(paths.stage, paths.parent);
    throw error;
  }
}

/** Persist a recovery journal and atomically swap the uploads directory. */
export function swapUploadRestoreStage(stageInfo) {
  const paths = journalPaths(stageInfo.upload, path.dirname(stageInfo.journal), stageInfo.id);
  if (paths.stage !== stageInfo.stage || paths.rollback !== stageInfo.rollback || paths.journal !== stageInfo.journal) throw new Error('RESTORE_JOURNAL_PATH_MISMATCH');
  if (pathExists(paths.rollback) || pathExists(paths.journal)) throw new Error('RESTORE_ALREADY_IN_PROGRESS');
  const stageStat = fs.lstatSync(paths.stage);
  if (!stageStat.isDirectory() || stageStat.isSymbolicLink()) throw new Error('INVALID_RESTORE_STAGE_DIRECTORY');
  const uploadStat = (() => { try { return fs.lstatSync(paths.upload); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } })();
  if (Boolean(uploadStat) !== Boolean(stageInfo.hadOriginal) || (uploadStat && (!uploadStat.isDirectory() || uploadStat.isSymbolicLink()))) throw new Error('LIVE_UPLOAD_DIRECTORY_CHANGED_DURING_RESTORE');
  const journal = {
    version: 1,
    backup_id: paths.id,
    upload_directory: paths.upload,
    stage_directory: paths.stage,
    rollback_directory: paths.rollback,
    had_original: Boolean(stageInfo.hadOriginal),
    state: 'prepared',
    created_at: new Date().toISOString()
  };
  writeJsonAtomic(paths.journal, journal);
  try {
    if (journal.had_original) fs.renameSync(paths.upload, paths.rollback);
    fsyncDirectory(paths.parent);
    fs.renameSync(paths.stage, paths.upload);
    fsyncDirectory(paths.parent);
    journal.state = 'uploads_swapped';
    journal.updated_at = new Date().toISOString();
    writeJsonAtomic(paths.journal, journal);
    return { ...paths, hadOriginal: journal.had_original, state: journal.state };
  } catch (error) {
    try { rollbackUploadRestore({ ...paths, hadOriginal: journal.had_original }); } catch {}
    throw error;
  }
}

/** Roll back filesystem state when the database transaction did not commit. */
export function discardUploadRestoreStage(stageInfo) {
  const paths = journalPaths(stageInfo.upload, path.dirname(stageInfo.journal), stageInfo.id);
  if (fs.existsSync(paths.stage)) removeDirectory(paths.stage, paths.parent);
  return { ok: true, action: 'stage_discarded' };
}

export function rollbackUploadRestore(restoreInfo) {
  const paths = journalPaths(restoreInfo.upload, path.dirname(restoreInfo.journal), restoreInfo.id);
  const hasUpload = pathExists(paths.upload);
  const hasStage = pathExists(paths.stage);
  const hasRollback = pathExists(paths.rollback);
  if (restoreInfo.hadOriginal) {
    if (hasRollback) {
      const rollbackStat = fs.lstatSync(paths.rollback);
      if (!rollbackStat.isDirectory() || rollbackStat.isSymbolicLink()) throw new Error('INVALID_RESTORE_ROLLBACK_DIRECTORY');
      if (hasUpload) removeDirectory(paths.upload, paths.parent);
      fs.renameSync(paths.rollback, paths.upload);
      fsyncDirectory(paths.parent);
    } else if (!(hasUpload && hasStage)) {
      throw new Error('RESTORE_ROLLBACK_DIRECTORY_MISSING');
    }
  } else if (hasUpload) {
    removeDirectory(paths.upload, paths.parent);
  }
  if (pathExists(paths.stage)) removeDirectory(paths.stage, paths.parent);
  try { fs.unlinkSync(paths.journal); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { ok: true, action: 'rolled_back' };
}

/** Finalize a committed restore, retaining the new uploads and deleting the old tree. */
export function finalizeUploadRestore(restoreInfo, { keepJournal = false } = {}) {
  const paths = journalPaths(restoreInfo.upload, path.dirname(restoreInfo.journal), restoreInfo.id);
  if (fs.existsSync(paths.rollback)) removeDirectory(paths.rollback, paths.parent);
  if (fs.existsSync(paths.stage)) removeDirectory(paths.stage, paths.parent);
  fsyncDirectory(paths.parent);
  if (!keepJournal) clearUploadRestoreJournal({ ...paths });
  return { ok: true, action: 'finalized' };
}

export function clearUploadRestoreJournal(restoreInfo) {
  const paths = journalPaths(restoreInfo.upload, path.dirname(restoreInfo.journal), restoreInfo.id);
  try { fs.unlinkSync(paths.journal); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return { ok: true };
}

/** Recover interrupted swaps: DB commit marker decides rollback vs finalize. */
export async function recoverPendingUploadRestores({ uploadDirectory, backupDirectory, db }) {
  if (!db || typeof db.get !== 'function' || typeof db.run !== 'function') throw new TypeError('INVALID_RESTORE_RECOVERY_DATABASE');
  const backupRoot = path.resolve(backupDirectory);
  let backupEntries = [];
  try {
    const rootStat = fs.lstatSync(backupRoot);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('INVALID_BACKUP_DIRECTORY');
    backupEntries = fs.readdirSync(backupRoot);
  } catch (error) { if (error.code !== 'ENOENT') throw error; }

  const lockFile = path.join(backupRoot, 'restore.lock');
  if (pathExists(lockFile)) {
    const lockStat = fs.lstatSync(lockFile);
    if (!lockStat.isFile() || lockStat.isSymbolicLink()) throw new Error('INVALID_RESTORE_LOCK_FILE');
    let lock;
    try { lock = JSON.parse(fs.readFileSync(lockFile, 'utf8')); } catch { throw new Error('INVALID_RESTORE_LOCK_FILE'); }
    if (!Number.isInteger(lock.pid) || lock.pid <= 0 || typeof lock.backup_id !== 'string') throw new Error('INVALID_RESTORE_LOCK_FILE');
    let active = false;
    try { process.kill(lock.pid, 0); active = true; }
    catch (error) { if (error.code === 'EPERM') active = true; else if (error.code !== 'ESRCH') throw error; }
    if (active) throw new Error('RESTORE_ALREADY_IN_PROGRESS');
  }

  const journals = backupEntries.filter(name => name.startsWith(JOURNAL_PREFIX) && name.endsWith('.json'));
  const journalIds = new Set();
  const result = { checked: 0, rolled_back: 0, finalized: 0 };
  for (const name of journals) {
    const id = name.slice(JOURNAL_PREFIX.length, -5);
    const paths = journalPaths(uploadDirectory, backupRoot, id);
    if (name !== path.basename(paths.journal)) throw new Error('INVALID_RESTORE_JOURNAL_NAME');
    const journalStat = fs.lstatSync(paths.journal);
    if (!journalStat.isFile() || journalStat.isSymbolicLink()) throw new Error('INVALID_RESTORE_JOURNAL_FILE');
    const journal = JSON.parse(fs.readFileSync(paths.journal, 'utf8'));
    if (journal.version !== 1 || journal.backup_id !== id || journal.upload_directory !== paths.upload ||
        journal.stage_directory !== paths.stage || journal.rollback_directory !== paths.rollback ||
        typeof journal.had_original !== 'boolean') throw new Error('INVALID_RESTORE_JOURNAL');
    journalIds.add(id);
    result.checked += 1;
    const marker = await db.get('SELECT value FROM site_settings WHERE `key`=?', [paths.markerKey]);
    if (marker) {
      finalizeUploadRestore({ ...paths, hadOriginal: journal.had_original }, { keepJournal: true });
      clearUploadRestoreJournal(paths);
      await db.run('DELETE FROM site_settings WHERE `key`=?', [paths.markerKey]);
      result.finalized += 1;
    } else {
      rollbackUploadRestore({ ...paths, hadOriginal: journal.had_original });
      result.rolled_back += 1;
    }
  }

  // A staging directory without a journal was never swapped into production and is safe to discard.
  const uploadParent = path.dirname(path.resolve(uploadDirectory));
  let parentEntries = [];
  try { parentEntries = fs.readdirSync(uploadParent); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const entry of parentEntries) {
    const stageMatch = /^\.gametroll-uploads-stage-([A-Za-z0-9-]{8,80})$/.exec(entry);
    if (stageMatch && !journalIds.has(stageMatch[1])) {
      removeDirectory(path.join(uploadParent, entry), uploadParent);
    }
    const rollbackMatch = /^\.gametroll-uploads-rollback-([A-Za-z0-9-]{8,80})$/.exec(entry);
    if (rollbackMatch && !journalIds.has(rollbackMatch[1])) throw new Error('ORPHANED_RESTORE_ROLLBACK_REQUIRES_MANUAL_RECOVERY');
  }

  // Atomic journal writes can leave a temp file if the process dies before rename.
  for (const entry of backupEntries) {
    const tempMatch = /^restore-journal-([A-Za-z0-9-]{8,80})\.json\.tmp-[A-Za-z0-9-]+$/.exec(entry);
    if (!tempMatch) continue;
    const id = tempMatch[1];
    const paths = journalPaths(uploadDirectory, backupRoot, id);
    if (!journalIds.has(id) && pathExists(paths.rollback)) throw new Error('ORPHANED_RESTORE_ROLLBACK_REQUIRES_MANUAL_RECOVERY');
    try { fs.unlinkSync(path.join(backupRoot, entry)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }

  try { fs.unlinkSync(lockFile); fsyncDirectory(backupRoot); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  return result;
}

export function getRestoreCommitMarkerKey(backupId) {
  return `__gametroll_restore_commit__:${safeId(backupId)}`;
}
