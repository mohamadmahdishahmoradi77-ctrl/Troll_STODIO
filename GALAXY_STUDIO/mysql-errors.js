/** MySQL duplicate-object error classifiers used for safe idempotent schema setup. */
export function isDuplicateIndexError(error) {
  const code = String(error?.code || '');
  const errno = Number(error?.errno);
  const message = String(error?.message || error || '');
  return errno === 1061 || code === 'ER_DUP_KEYNAME' || /already exists|duplicate key name/i.test(message);
}

export function isDuplicateColumnError(error) {
  const code = String(error?.code || '');
  const errno = Number(error?.errno);
  const message = String(error?.message || error || '');
  return errno === 1060 || code === 'ER_DUP_FIELDNAME' || /duplicate column|column already exists/i.test(message);
}
