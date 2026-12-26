function pad(value, width = 2) {
  return String(value).padStart(width, '0');
}

/** Preserve MySQL temporal values as SQL-compatible local wall-clock strings. */
export function serializeBackupDate(value) {
  if (!(value instanceof Date) || !Number.isFinite(value.getTime())) throw new TypeError('INVALID_BACKUP_DATE');
  return `${pad(value.getFullYear(), 4)}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}.${pad(value.getMilliseconds(), 3)}`;
}

/** Convert driver-specific values into the primitive JSON shapes accepted by restore validation. */
export function serializeBackupRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError('INVALID_BACKUP_ROWS');
  return rows.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Buffer.isBuffer(row)) throw new TypeError('INVALID_BACKUP_ROW');
    const result = {};
    for (const [column, value] of Object.entries(row)) {
      if (value instanceof Date) result[column] = serializeBackupDate(value);
      else if (typeof value === 'bigint') result[column] = value.toString();
      else if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) throw new TypeError('UNSUPPORTED_BACKUP_BINARY_VALUE');
      else if (value === null || typeof value === 'string' || typeof value === 'boolean') result[column] = value;
      else if (typeof value === 'number' && Number.isFinite(value)) result[column] = value;
      else throw new TypeError('UNSUPPORTED_BACKUP_COLUMN_VALUE');
    }
    return result;
  });
}
