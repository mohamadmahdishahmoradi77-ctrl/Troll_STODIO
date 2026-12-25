import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBackupBundle, readBackupBundle, loadManifestAssets } from '../backup-bundle.js';
import { createZipArchive, readZipArchive } from '../backup-archive.js';

const bytes = Buffer.from([0, 1, 2, 3, 4, 255]);
const snapshot = { version: 1, created_at: '2026-10-31T12:00:00.000Z', tables: { users: [{ id: 'u1', username: 'test' }], games: [] } };
const manifest = (overrides = {}) => ({
  ok: true,
  assets: [{ filename: 'cover.webp', relative_path: 'uploads/cover.webp', size: bytes.length,
    sha256: crypto.createHash('sha256').update(bytes).digest('hex'), referenced_by: [{ source: 'games.img', entity_id: 'g1' }],
    orphan_candidate: false, data: bytes }],
  missing_references: [], invalid_references: [], skipped_entries: [],
  ...overrides
});

function makeBundle(overrides = {}) {
  return createBackupBundle({ backupId: 'backup-test-001', createdAt: '2026-10-31T12:00:00.000Z', databaseSnapshot: snapshot, assetManifest: manifest(overrides) });
}

test('combined bundle round-trips database snapshot, uploads, and shared backup identity', () => {
  const built = makeBundle();
  const restored = readBackupBundle(built.archive);
  assert.equal(restored.manifest.backup_id, 'backup-test-001');
  assert.deepEqual(restored.databaseSnapshot, snapshot);
  assert.equal(restored.assets.length, 1);
  assert.deepEqual(restored.assets[0].data, bytes);
  assert.equal(restored.manifest.database.sha256, crypto.createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'));
  assert.equal(built.archive_sha256, restored.archive_sha256);
});

test('bundle creation fails closed when any referenced upload is missing or invalid', () => {
  assert.throws(() => makeBundle({ missing_references: [{ filename: 'missing.webp' }] }), /BACKUP_ASSET_REFERENCES_MISSING/);
  assert.throws(() => makeBundle({ invalid_references: [{ url: '/uploads/../x' }] }), /BACKUP_ASSET_REFERENCES_INVALID/);
  assert.throws(() => makeBundle({ skipped_entries: ['symlink.webp'] }), /BACKUP_ASSET_ENTRIES_SKIPPED/);
});

test('bundle creation rejects mismatched asset size or SHA-256', () => {
  const badSize = manifest(); badSize.assets[0].size += 1;
  assert.throws(() => createBackupBundle({ backupId: 'x', databaseSnapshot: snapshot, assetManifest: badSize }), /BACKUP_ASSET_CHECKSUM_MISMATCH/);
  const badHash = manifest(); badHash.assets[0].sha256 = '0'.repeat(64);
  assert.throws(() => createBackupBundle({ backupId: 'x', databaseSnapshot: snapshot, assetManifest: badHash }), /BACKUP_ASSET_CHECKSUM_MISMATCH/);
});

test('bundle reader rejects a corrupt database snapshot before returning it', () => {
  const archive = Buffer.from(makeBundle().archive);
  const marker = Buffer.from('database/snapshot.json');
  const nameOffset = archive.indexOf(marker);
  assert.notEqual(nameOffset, -1);
  // Alter the first compressed byte after the local header/name.
  const localOffset = 0;
  const dataOffset = localOffset + 30 + archive.readUInt16LE(localOffset + 26) + archive.readUInt16LE(localOffset + 28);
  archive[dataOffset] ^= 0x80;
  assert.throws(() => readBackupBundle(archive), /ARCHIVE_CHECKSUM_MISMATCH/);
});

test('bundle reader rejects missing and unexpected archive entries', () => {
  const good = makeBundle().archive;
  const entries = readZipArchive(good);
  const withoutAsset = createZipArchive([...entries].filter(([name]) => name !== 'uploads/cover.webp').map(([name, data]) => ({ name, data })));
  assert.throws(() => readBackupBundle(withoutAsset), /BACKUP_BUNDLE_ASSET_CHECKSUM_MISMATCH/);
  const withExtra = createZipArchive([...entries].map(([name, data]) => ({ name, data })).concat([{ name: 'unexpected.txt', data: 'x' }]));
  assert.throws(() => readBackupBundle(withExtra), /BACKUP_BUNDLE_UNEXPECTED_ENTRY/);
});

test('bundle reader rejects malformed manifest JSON and invalid database shape', () => {
  const entries = readZipArchive(makeBundle().archive);
  const malformed = createZipArchive([...entries].map(([name, data]) => ({ name, data: name === 'backup-manifest.json' ? Buffer.from('{') : data })));
  assert.throws(() => readBackupBundle(malformed), /BACKUP_BUNDLE_INVALID_JSON/);
});


test('manifest asset loader reads only regular files confined to the upload root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-assets-'));
  try {
    fs.writeFileSync(path.join(root, 'cover.webp'), bytes);
    const loaded = loadManifestAssets(root, manifest());
    assert.deepEqual(loaded[0].data, bytes);
    fs.unlinkSync(path.join(root, 'cover.webp'));
    fs.symlinkSync('/etc/passwd', path.join(root, 'cover.webp'));
    assert.throws(() => loadManifestAssets(root, manifest()), /BACKUP_ASSET_NOT_REGULAR_FILE/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('manifest asset loader rejects changed files and a symlinked upload root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-assets-'));
  const link = `${root}-link`;
  try {
    fs.writeFileSync(path.join(root, 'cover.webp'), Buffer.from('different'));
    assert.throws(() => loadManifestAssets(root, manifest()), /BACKUP_ASSET_CHANGED_DURING_SNAPSHOT/);
    fs.symlinkSync(root, link);
    assert.throws(() => loadManifestAssets(link, manifest()), /UPLOAD_DIRECTORY_UNAVAILABLE/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(link, { recursive: true, force: true });
  }
});

test('bundle creation cross-checks database upload references and rejects omitted referenced files', () => {
  const referencedSnapshot = { ...snapshot, tables: { ...snapshot.tables, games: [{ id: 'g1', img: '/uploads/missing.webp' }] } };
  assert.throws(() => createBackupBundle({ backupId: 'missing-ref', databaseSnapshot: referencedSnapshot, assetManifest: manifest({ assets: [] }) }), /BACKUP_BUNDLE_SNAPSHOT_ASSET_MISSING/);
});

test('bundle creation resolves incentive image references and nested site-settings upload URLs', () => {
  const referencedSnapshot = { version: 1, tables: {
    images: [{ id: 'image-1', path: '/uploads/cover.webp', optimized_webp: null, optimized_avif: null }],
    incentive_plans: [{ id: 'plan-1', image_id: 'image-1' }],
    site_settings: [{ key: 'branding', value: JSON.stringify({ hero: { image: '/uploads/cover.webp' } }) }]
  } };
  const built = createBackupBundle({ backupId: 'nested-ref', databaseSnapshot: referencedSnapshot, assetManifest: manifest() });
  assert.equal(readBackupBundle(built.archive).assets.length, 1);
});

test('bundle creation rejects malformed local upload references in database snapshot', () => {
  const referencedSnapshot = { ...snapshot, tables: { ...snapshot.tables, games: [{ id: 'g1', img: '/uploads/../secret.webp' }] } };
  assert.throws(() => createBackupBundle({ backupId: 'bad-ref', databaseSnapshot: referencedSnapshot, assetManifest: manifest({ assets: [] }) }), /BACKUP_SNAPSHOT_HAS_INVALID_UPLOAD_REFERENCE/);
});
