import assert from 'node:assert/strict';
import { validateBackupPayload } from '../backup-validation.js';

const allowed = ['users', 'sessions', 'owner_reports'];
const complete = { version: 1, tables: { users: [{ id: 'u1', username: 'owner' }], sessions: [], owner_reports: [] } };
assert.deepEqual(validateBackupPayload(complete, allowed), { ok: true });
assert.equal(validateBackupPayload({ version: 1, tables: { users: [{ id: 'u1' }], sessions: [] } }, allowed).ok, false, 'missing allowed tables must be rejected');
assert.equal(validateBackupPayload({ version: 1, tables: { sessions: [], owner_reports: [] } }, allowed).ok, false, 'users table is required');
assert.equal(validateBackupPayload({ version: 1, tables: { users: {}, sessions: [], owner_reports: [] } }, allowed).ok, false, 'table values must be arrays');
assert.equal(validateBackupPayload({ version: 1, tables: { users: [], sessions: [], owner_reports: [], injected_table: [] } }, allowed).ok, false, 'unknown tables must be rejected');
assert.equal(validateBackupPayload({ version: 1, tables: { users: [{ 'x); DROP TABLE users;--': 'x' }], sessions: [], owner_reports: [] } }, allowed).ok, false, 'unsafe column names must be rejected');
assert.equal(validateBackupPayload({ version: 1, tables: { users: [{ id: { nested: true } }], sessions: [], owner_reports: [] } }, allowed).ok, false, 'nested values must be rejected');
assert.equal(validateBackupPayload({ version: 2, tables: { users: [], sessions: [], owner_reports: [] } }, allowed).ok, false, 'unknown backup versions must be rejected');

const legacyAllowed = ['users','sessions','free_content','pack_ownership','pack_content_entitlements','game_downloads','tutorial_packs'];
const legacyBackup = { version: 1, tables: { users: [{ id: 'owner' }], sessions: [], game_downloads: [], tutorial_packs: [] } };
assert.deepEqual(validateBackupPayload(legacyBackup, legacyAllowed, ['free_content','pack_ownership','pack_content_entitlements']), { ok: true }, 'only tables with an explicit preserve/rebuild path may be absent');
const missingRequired = { version: 1, tables: { users: [{ id: 'owner' }], sessions: [], game_downloads: [] } };
assert.equal(validateBackupPayload(missingRequired, legacyAllowed, ['free_content','pack_ownership','pack_content_entitlements']).ok, false, 'optional list cannot silently omit a required table');
console.log('Backup validation tests passed: complete restore set, explicitly optional legacy tables, safe row shapes, and rejection before destructive restore.');
