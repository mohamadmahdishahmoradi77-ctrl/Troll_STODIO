import test from 'node:test';
import assert from 'node:assert/strict';
import { serializeBackupDate, serializeBackupRows } from '../backup-serialization.js';

test('MySQL Date values serialize to SQL-compatible local wall-clock strings', () => {
  const value = new Date(2026, 9, 31, 14, 5, 6, 7);
  assert.equal(serializeBackupDate(value), '2026-10-31 14:05:06.007');
});

test('backup row serializer preserves primitives, bigint precision, and temporal values', () => {
  const rows = serializeBackupRows([{ id: '1', amount: 9007199254740993n, created_at: new Date(2026, 0, 2, 3, 4, 5), active: true, note: null }]);
  assert.deepEqual(rows, [{ id: '1', amount: '9007199254740993', created_at: '2026-01-02 03:04:05.000', active: true, note: null }]);
});

test('backup row serializer rejects binary columns instead of silently corrupting them', () => {
  assert.throws(() => serializeBackupRows([{ file: Buffer.from([1, 2, 3]) }]), /UNSUPPORTED_BACKUP_BINARY_VALUE/);
  assert.throws(() => serializeBackupRows([{ file: new Uint8Array([1, 2, 3]) }]), /UNSUPPORTED_BACKUP_BINARY_VALUE/);
});

test('backup row serializer rejects unsupported object values and non-finite numbers', () => {
  assert.throws(() => serializeBackupRows([{ value: { nested: true } }]), /UNSUPPORTED_BACKUP_COLUMN_VALUE/);
  assert.throws(() => serializeBackupRows([{ value: Number.NaN }]), /UNSUPPORTED_BACKUP_COLUMN_VALUE/);
});

test('backup row serializer rejects invalid dates and malformed row collections', () => {
  assert.throws(() => serializeBackupDate(new Date('invalid')), /INVALID_BACKUP_DATE/);
  assert.throws(() => serializeBackupRows({ id: 1 }), /INVALID_BACKUP_ROWS/);
  assert.throws(() => serializeBackupRows([null]), /INVALID_BACKUP_ROW/);
});
