import fs from 'node:fs';

function validateBytes(value, code) {
  if (!Number.isSafeInteger(value) || value < 0) throw new TypeError(code);
  return value;
}

/** Read filesystem capacity without creating or modifying files. */
export function readStorageStats(directory) {
  let stats;
  try { stats = fs.statfsSync(directory); }
  catch { throw new Error('BACKUP_STORAGE_CHECK_UNAVAILABLE'); }
  const blockSize = Number(stats.bsize);
  const totalBytes = Number(stats.blocks) * blockSize;
  const availableBytes = Number(stats.bavail) * blockSize;
  const freeBytes = Number(stats.bfree) * blockSize;
  if (![blockSize, totalBytes, availableBytes, freeBytes].every(Number.isFinite) || blockSize <= 0 || totalBytes < 0 || availableBytes < 0 || freeBytes < 0) {
    throw new Error('BACKUP_STORAGE_STATS_INVALID');
  }
  return { total_bytes: Math.floor(totalBytes), available_bytes: Math.floor(availableBytes), free_bytes: Math.floor(freeBytes) };
}

/** Fail before writes when the requested operation would consume the configured safety reserve. */
export function assertStorageCapacity(directory, { requiredBytes = 0, reserveBytes = 128 * 1024 * 1024 } = {}) {
  validateBytes(requiredBytes, 'INVALID_REQUIRED_STORAGE_BYTES');
  validateBytes(reserveBytes, 'INVALID_STORAGE_RESERVE_BYTES');
  const stats = readStorageStats(directory);
  const needed = requiredBytes + reserveBytes;
  if (!Number.isSafeInteger(needed) || stats.available_bytes < needed) {
    const error = new Error('INSUFFICIENT_BACKUP_STORAGE');
    error.code = 'ENOSPC';
    error.required_bytes = needed;
    error.available_bytes = stats.available_bytes;
    throw error;
  }
  return { ...stats, required_bytes: requiredBytes, reserve_bytes: reserveBytes };
}
