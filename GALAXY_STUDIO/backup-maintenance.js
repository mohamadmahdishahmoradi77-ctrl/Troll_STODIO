import fs from 'node:fs';
import path from 'node:path';

const BACKUP_FILENAME = /^backup-[A-Za-z0-9T-]+\.(?:json|zip)$/;
const BACKUP_TEMP_FILENAME = /^backup-[A-Za-z0-9T-]+\.zip\.tmp-[A-Za-z0-9-]+$/;

/**
 * Remove only stale backup files that have no matching database record.
 * A grace period protects files between their filesystem write and DB insert.
 * Registered backups and non-backup files are never touched.
 */
export function cleanupOrphanBackupFiles(backupDirectory, registeredRecords = [], {
  now = Date.now(),
  gracePeriodMs = 60 * 60 * 1000
} = {}) {
  if (!Number.isFinite(now) || !Number.isFinite(gracePeriodMs) || gracePeriodMs < 0) {
    throw new TypeError('INVALID_BACKUP_CLEANUP_OPTIONS');
  }

  let directory;
  try {
    const stat = fs.lstatSync(backupDirectory);
    if (!stat.isDirectory() || stat.isSymbolicLink()) return { scanned: 0, removed: 0, skipped: 0 };
    directory = fs.realpathSync(backupDirectory);
  } catch {
    return { scanned: 0, removed: 0, skipped: 0 };
  }

  const registered = new Set(
    registeredRecords
      .map(record => record && typeof record.filename === 'string' ? record.filename : null)
      .filter(Boolean)
  );
  const cutoff = now - gracePeriodMs;
  let scanned = 0;
  let removed = 0;
  let skipped = 0;

  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const isFinalBackup = BACKUP_FILENAME.test(entry.name);
    const isTempBackup = BACKUP_TEMP_FILENAME.test(entry.name);
    if ((!isFinalBackup && !isTempBackup) || registered.has(entry.name)) continue;
    scanned += 1;
    const candidate = path.join(directory, entry.name);
    try {
      const stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.mtimeMs > cutoff) {
        skipped += 1;
        continue;
      }
      if (path.dirname(fs.realpathSync(candidate)) !== directory) {
        skipped += 1;
        continue;
      }
      fs.unlinkSync(candidate);
      removed += 1;
    } catch {
      skipped += 1;
    }
  }

  return { scanned, removed, skipped };
}
