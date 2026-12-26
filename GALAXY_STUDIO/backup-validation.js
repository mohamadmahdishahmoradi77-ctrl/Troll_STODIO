const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Validate the complete restore set before any destructive restore query is run.
 * Only explicitly named legacy tables may be absent; the restore route must preserve
 * or rebuild those tables before/after the main transaction. */
export function validateBackupPayload(data, allowedTables, optionalMissingTables = ['pack_ownership', 'pack_content_entitlements']) {
  if (!isPlainObject(data) || data.version !== 1 || !isPlainObject(data.tables)) {
    return { ok: false, error: 'INVALID_BACKUP' };
  }
  if (!Object.prototype.hasOwnProperty.call(data.tables, 'users') || !Array.isArray(data.tables.users)) {
    return { ok: false, error: 'INVALID_BACKUP_USERS' };
  }
  const allowed = new Set(allowedTables);
  const optionalMissing = new Set(optionalMissingTables.filter(table => allowed.has(table)));
  const missingTables = [...allowed].filter(table => !Object.prototype.hasOwnProperty.call(data.tables, table) && !optionalMissing.has(table));
  if (missingTables.length) return { ok: false, error: 'INVALID_BACKUP_MISSING_TABLES', missingTables };
  for (const [table, rows] of Object.entries(data.tables)) {
    if (!allowed.has(table) || !Array.isArray(rows)) return { ok: false, error: 'INVALID_BACKUP_TABLES' };
    for (const row of rows) {
      if (!isPlainObject(row)) return { ok: false, error: 'INVALID_BACKUP_ROW' };
      for (const [column, value] of Object.entries(row)) {
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(column)) return { ok: false, error: 'INVALID_BACKUP_COLUMN' };
        if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) {
          return { ok: false, error: 'INVALID_BACKUP_VALUE' };
        }
      }
    }
  }
  return { ok: true };
}
