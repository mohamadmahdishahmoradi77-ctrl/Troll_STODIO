/** Normalize the small PostgreSQL/SQLite SQL subset shared by the runtime for MySQL. */
export function normalizeMysqlSql(sql) {
  let statement = String(sql ?? '');
  const hasTrailingSemicolon = /;\s*$/.test(statement);
  if (hasTrailingSemicolon) statement = statement.replace(/;\s*$/, '');

  // ON CONFLICT ... DO NOTHING maps to INSERT IGNORE for MySQL/MariaDB.
  if (/INSERT\s+INTO/i.test(statement) && /ON\s+CONFLICT(?:\s*\([^)]*\))?\s+DO\s+NOTHING/i.test(statement)) {
    statement = statement.replace(/INSERT\s+INTO/i, 'INSERT IGNORE INTO');
    statement = statement.replace(/\s+ON\s+CONFLICT(?:\s*\([^)]*\))?\s+DO\s+NOTHING\s*$/i, '');
    return statement.trimEnd() + (hasTrailingSemicolon ? ';' : '');
  }

  // ON CONFLICT (...) DO UPDATE SET x=EXCLUDED.x maps to MySQL duplicate-key syntax.
  statement = statement.replace(/\s+ON\s+CONFLICT\s*\([^)]*\)\s+DO\s+UPDATE\s+SET\s+/i, ' ON DUPLICATE KEY UPDATE ');
  statement = statement.replace(/\bEXCLUDED\.([A-Za-z_][A-Za-z0-9_]*)/gi, 'VALUES($1)');
  return statement + (hasTrailingSemicolon ? ';' : '');
}
