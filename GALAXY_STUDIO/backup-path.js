import fs from 'node:fs';
import path from 'node:path';

/** Resolve a database backup record only when it points to a regular file directly
 * inside this application's private backups directory. Reject traversal and symlinks. */
export function resolveBackupFilePath(backupDirectory, record) {
  if (!record || typeof record.filename !== 'string') return null;
  const filename = record.filename;
  if (!/^backup-[A-Za-z0-9T-]+\.(?:json|zip)$/.test(filename) || path.basename(filename) !== filename) return null;

  try {
    // The DB path column may refer to an older cPanel deployment directory.
    // Never trust it for filesystem access; rebuild the path from the validated filename.
    const privateDir = fs.realpathSync(backupDirectory);
    const expectedPath = path.resolve(backupDirectory, filename);
    const stat = fs.lstatSync(expectedPath);
    if (!stat.isFile() || stat.isSymbolicLink()) return null;
    const realFile = fs.realpathSync(expectedPath);
    if (path.dirname(realFile) !== privateDir) return null;
    return realFile;
  } catch {
    return null;
  }
}
