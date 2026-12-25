import assert from 'node:assert/strict';
import { isDuplicateColumnError, isDuplicateIndexError } from '../mysql-errors.js';

assert.equal(isDuplicateIndexError({ code: 'ER_DUP_KEYNAME', errno: 1061, message: "Duplicate key name 'idx_example'" }), true);
assert.equal(isDuplicateIndexError(new Error("Duplicate key name 'idx_example'")), true);
assert.equal(isDuplicateIndexError(new Error('Index already exists')), true);
assert.equal(isDuplicateIndexError({ code: 'ER_DUP_ENTRY', errno: 1062, message: 'Duplicate entry' }), false);
assert.equal(isDuplicateIndexError(new Error('Access denied')), false);

assert.equal(isDuplicateColumnError({ code: 'ER_DUP_FIELDNAME', errno: 1060, message: "Duplicate column name 'status'" }), true);
assert.equal(isDuplicateColumnError(new Error("Duplicate column name 'status'")), true);
assert.equal(isDuplicateColumnError(new Error('Column already exists')), true);
assert.equal(isDuplicateColumnError(new Error('Access denied')), false);
console.log('MySQL idempotent schema error tests passed: duplicate index/column detection and unrelated-error propagation.');
