import fs from 'node:fs';
import path from 'node:path';
import { createZipArchive, readZipArchive, sha256Hex } from './backup-archive.js';
import { normalizeUploadReference } from './upload-asset-manifest.js';

const FORMAT = 'game-troll-combined-backup';
const DATABASE_ENTRY = 'database/snapshot.json';
const MANIFEST_ENTRY = 'backup-manifest.json';
const MAX_BUNDLE_BYTES = 256 * 1024 * 1024;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}


/** Read the exact regular files named by a manifest without following symlinks. */
export function loadManifestAssets(uploadDirectory, assetManifest) {
  if (!assetManifest || assetManifest.ok !== true || !Array.isArray(assetManifest.assets)) throw new TypeError('INVALID_ASSET_MANIFEST');
  let root;
  try {
    const rootStat = fs.lstatSync(uploadDirectory);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error();
    root = fs.realpathSync(uploadDirectory);
  } catch {
    throw new Error('UPLOAD_DIRECTORY_UNAVAILABLE');
  }
  return assetManifest.assets.map(asset => {
    if (!asset || typeof asset.filename !== 'string' || asset.relative_path !== `uploads/${asset.filename}` ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.filename) || asset.filename.includes('..')) {
      throw new Error('INVALID_BACKUP_ASSET_RECORD');
    }
    const file = path.join(root, asset.filename);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('BACKUP_ASSET_NOT_REGULAR_FILE');
    const real = fs.realpathSync(file);
    if (path.dirname(real) !== root) throw new Error('BACKUP_ASSET_PATH_ESCAPE');
    const data = fs.readFileSync(real);
    if (data.length !== asset.size || sha256Hex(data) !== asset.sha256) throw new Error('BACKUP_ASSET_CHANGED_DURING_SNAPSHOT');
    return { ...asset, data };
  });
}


function collectSnapshotUploadFilenames(databaseSnapshot) {
  const tables = databaseSnapshot?.tables || {};
  const refs = [];
  const add = (value, source) => {
    if (typeof value !== 'string' || !value.trim()) return;
    const filename = normalizeUploadReference(value);
    if (filename) refs.push({ filename, source });
    else if (value.trim().startsWith('/uploads/') || value.trim().startsWith('uploads/')) throw new Error('BACKUP_SNAPSHOT_HAS_INVALID_UPLOAD_REFERENCE');
  };
  const columns = [
    ['images', 'path'], ['images', 'optimized_webp'], ['images', 'optimized_avif'],
    ['games', 'img'], ['packs', 'img'], ['news', 'img'], ['tutorials', 'img'],
    ['free_content', 'thumbnail_url'], ['users', 'avatar_url'], ['club_badge_families', 'reference_image_url']
  ];
  for (const [table, column] of columns) {
    for (const row of Array.isArray(tables[table]) ? tables[table] : []) add(row?.[column], `${table}.${column}`);
  }
  const imagesById = new Map((Array.isArray(tables.images) ? tables.images : []).map(row => [String(row.id), row]));
  for (const plan of Array.isArray(tables.incentive_plans) ? tables.incentive_plans : []) {
    const image = imagesById.get(String(plan.image_id));
    if (image) for (const column of ['path', 'optimized_webp', 'optimized_avif']) add(image[column], `incentive_plans.image_id->images.${column}`);
  }
  const visit = (value, source) => {
    if (typeof value === 'string') { if (value.includes('/uploads/') || value.startsWith('uploads/')) add(value, source); return; }
    if (Array.isArray(value)) { for (const item of value) visit(item, source); return; }
    if (isObject(value)) for (const item of Object.values(value)) visit(item, source);
  };
  for (const row of Array.isArray(tables.site_settings) ? tables.site_settings : []) {
    let value = row.value;
    if (typeof value === 'string') { try { value = JSON.parse(value); } catch {} }
    visit(value, `site_settings.${row.key}`);
  }
  return refs;
}

function assertSnapshotAssetsPresent(databaseSnapshot, assetNames) {
  const missing = collectSnapshotUploadFilenames(databaseSnapshot).filter(ref => !assetNames.has(ref.filename));
  if (missing.length) throw new Error('BACKUP_BUNDLE_SNAPSHOT_ASSET_MISSING');
}

/** Create a verified database + uploads bundle from a DB snapshot and asset manifest. */
export function createBackupBundle({ backupId, createdAt = new Date().toISOString(), databaseSnapshot, assetManifest }) {
  if (typeof backupId !== 'string' || !backupId || !isObject(databaseSnapshot) || !isObject(databaseSnapshot.tables)) {
    throw new TypeError('INVALID_BACKUP_BUNDLE_INPUT');
  }
  if (!isObject(assetManifest) || assetManifest.ok !== true || !Array.isArray(assetManifest.assets)) {
    throw new TypeError('INVALID_ASSET_MANIFEST');
  }
  if (assetManifest.missing_references?.length) throw new Error('BACKUP_ASSET_REFERENCES_MISSING');
  if (assetManifest.invalid_references?.length) throw new Error('BACKUP_ASSET_REFERENCES_INVALID');
  if (assetManifest.skipped_entries?.length) throw new Error('BACKUP_ASSET_ENTRIES_SKIPPED');

  const assetNames = new Set(assetManifest.assets.map(asset => asset?.filename).filter(name => typeof name === 'string'));
  assertSnapshotAssetsPresent(databaseSnapshot, assetNames);
  const databaseBytes = Buffer.from(JSON.stringify(databaseSnapshot));
  const entries = [{ name: DATABASE_ENTRY, data: databaseBytes }];
  const assetRecords = [];
  const seen = new Set();
  let totalAssetBytes = 0;

  for (const asset of assetManifest.assets) {
    if (!asset || typeof asset.filename !== 'string' || !/^uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(asset.relative_path || '') ||
        asset.relative_path !== `uploads/${asset.filename}` || seen.has(asset.filename) ||
        !Number.isSafeInteger(asset.size) || asset.size < 0 || !/^[a-f0-9]{64}$/.test(asset.sha256 || '')) {
      throw new Error('INVALID_BACKUP_ASSET_RECORD');
    }
    seen.add(asset.filename);
    const data = Buffer.isBuffer(asset.data) ? asset.data : null;
    if (!data || data.length !== asset.size || sha256Hex(data) !== asset.sha256) throw new Error('BACKUP_ASSET_CHECKSUM_MISMATCH');
    totalAssetBytes += data.length;
    if (totalAssetBytes + databaseBytes.length > MAX_BUNDLE_BYTES) throw new RangeError('BACKUP_BUNDLE_SIZE_LIMIT_EXCEEDED');
    entries.push({ name: asset.relative_path, data });
    assetRecords.push({
      filename: asset.filename,
      path: asset.relative_path,
      size: asset.size,
      sha256: asset.sha256,
      referenced_by: Array.isArray(asset.referenced_by) ? asset.referenced_by : [],
      orphan_candidate: Boolean(asset.orphan_candidate)
    });
  }

  const manifest = {
    format: FORMAT,
    version: 1,
    backup_id: backupId,
    created_at: createdAt,
    database: { path: DATABASE_ENTRY, size: databaseBytes.length, sha256: sha256Hex(databaseBytes) },
    assets: assetRecords,
    asset_count: assetRecords.length,
    total_asset_bytes: totalAssetBytes
  };
  entries.push({ name: MANIFEST_ENTRY, data: Buffer.from(JSON.stringify(manifest)) });
  const archive = createZipArchive(entries, { createdAt, maxEntries: 20002, maxTotalBytes: MAX_BUNDLE_BYTES });
  const verified = readBackupBundle(archive);
  if (verified.manifest.backup_id !== backupId) throw new Error('BACKUP_BUNDLE_POST_WRITE_VERIFY_FAILED');
  return { archive, manifest, archive_sha256: sha256Hex(archive), archive_size: archive.length };
}

/** Verify the full bundle before exposing its database snapshot or asset bytes. */
export function readBackupBundle(archive, { maxTotalUncompressedBytes = MAX_BUNDLE_BYTES } = {}) {
  const entries = readZipArchive(archive, { maxEntries: 20002, maxTotalUncompressedBytes, maxEntryBytes: MAX_BUNDLE_BYTES });
  const manifestBytes = entries.get(MANIFEST_ENTRY);
  const databaseBytes = entries.get(DATABASE_ENTRY);
  if (!manifestBytes || !databaseBytes) throw new Error('BACKUP_BUNDLE_REQUIRED_ENTRY_MISSING');

  let manifest;
  let databaseSnapshot;
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'));
    databaseSnapshot = JSON.parse(databaseBytes.toString('utf8'));
  } catch {
    throw new Error('BACKUP_BUNDLE_INVALID_JSON');
  }
  if (!isObject(manifest) || manifest.format !== FORMAT || manifest.version !== 1 ||
      typeof manifest.backup_id !== 'string' || !manifest.backup_id ||
      !isObject(manifest.database) || manifest.database.path !== DATABASE_ENTRY ||
      !Array.isArray(manifest.assets) || !isObject(databaseSnapshot) || !isObject(databaseSnapshot.tables)) {
    throw new Error('BACKUP_BUNDLE_INVALID_MANIFEST');
  }
  if (manifest.database.size !== databaseBytes.length || manifest.database.sha256 !== sha256Hex(databaseBytes)) {
    throw new Error('BACKUP_BUNDLE_DATABASE_CHECKSUM_MISMATCH');
  }

  const assetNames = new Set(manifest.assets.map(record => record?.filename).filter(name => typeof name === 'string'));
  assertSnapshotAssetsPresent(databaseSnapshot, assetNames);
  const expectedNames = new Set([MANIFEST_ENTRY, DATABASE_ENTRY]);
  const assets = [];
  let totalAssetBytes = 0;
  for (const record of manifest.assets) {
    if (!isObject(record) || typeof record.filename !== 'string' || record.path !== `uploads/${record.filename}` ||
        !/^uploads\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(record.path) || expectedNames.has(record.path) ||
        !Number.isSafeInteger(record.size) || record.size < 0 || !/^[a-f0-9]{64}$/.test(record.sha256 || '')) {
      throw new Error('BACKUP_BUNDLE_INVALID_ASSET_RECORD');
    }
    expectedNames.add(record.path);
    const data = entries.get(record.path);
    if (!data || data.length !== record.size || sha256Hex(data) !== record.sha256) throw new Error('BACKUP_BUNDLE_ASSET_CHECKSUM_MISMATCH');
    totalAssetBytes += data.length;
    assets.push({ ...record, data });
  }
  if (entries.size !== expectedNames.size || [...entries.keys()].some(name => !expectedNames.has(name))) throw new Error('BACKUP_BUNDLE_UNEXPECTED_ENTRY');
  if (manifest.asset_count !== assets.length || manifest.total_asset_bytes !== totalAssetBytes) throw new Error('BACKUP_BUNDLE_ASSET_TOTAL_MISMATCH');
  return { manifest, databaseSnapshot, assets, archive_sha256: sha256Hex(archive) };
}
