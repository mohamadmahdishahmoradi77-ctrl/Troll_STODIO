import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SAFE_UPLOAD_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function normalizeUploadReference(value) {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input.startsWith('/uploads/') || input.includes('\\') || /[\u0000-\u001f\u007f]/.test(input)) return null;
  const pathPart = input.split('?', 1)[0];
  const filename = pathPart.slice('/uploads/'.length);
  if (!SAFE_UPLOAD_NAME.test(filename) || filename.includes('..') || filename.includes('/') || filename.includes('#')) return null;
  return filename;
}

/** Build a read-only inventory for a future DB+uploads backup. Never deletes files. */
export function buildUploadAssetManifest(uploadDirectory, references = [], { createdAt = new Date().toISOString() } = {}) {
  let directory;
  try {
    const rootStat = fs.lstatSync(uploadDirectory);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return { ok: false, error: 'INVALID_UPLOAD_DIRECTORY' };
    directory = fs.realpathSync(uploadDirectory);
  } catch {
    return { ok: false, error: 'UPLOAD_DIRECTORY_UNAVAILABLE' };
  }

  const refsByFilename = new Map();
  const invalidReferences = [];
  for (const ref of references) {
    const filename = normalizeUploadReference(ref?.url);
    if (!filename) {
      const value = typeof ref?.url === 'string' ? ref.url.trim() : '';
      // External HTTP(S) media is outside the local uploads inventory, not an error.
      if (value.startsWith('/uploads/') || value.startsWith('uploads/')) {
        invalidReferences.push({ url: value, source: String(ref.source || 'unknown'), entity_id: ref.entity_id == null ? null : String(ref.entity_id) });
      }
      continue;
    }
    if (!refsByFilename.has(filename)) refsByFilename.set(filename, []);
    refsByFilename.get(filename).push({ source: String(ref.source || 'unknown'), entity_id: ref.entity_id == null ? null : String(ref.entity_id) });
  }

  const assets = [];
  const skippedEntries = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!SAFE_UPLOAD_NAME.test(entry.name) || entry.name.includes('..')) {
      skippedEntries.push(entry.name);
      continue;
    }
    const absolutePath = path.join(directory, entry.name);
    try {
      const stat = fs.lstatSync(absolutePath);
      if (!stat.isFile() || stat.isSymbolicLink()) {
        skippedEntries.push(entry.name);
        continue;
      }
      const realPath = fs.realpathSync(absolutePath);
      if (path.dirname(realPath) !== directory) {
        skippedEntries.push(entry.name);
        continue;
      }
      const bytes = fs.readFileSync(realPath);
      assets.push({
        filename: entry.name,
        relative_path: `uploads/${entry.name}`,
        size: stat.size,
        sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
        referenced_by: refsByFilename.get(entry.name) || [],
        orphan_candidate: !refsByFilename.has(entry.name)
      });
    } catch {
      skippedEntries.push(entry.name);
    }
  }

  const present = new Set(assets.map(asset => asset.filename));
  const missingReferences = [...refsByFilename.entries()]
    .filter(([filename]) => !present.has(filename))
    .map(([filename, sources]) => ({ filename, referenced_by: sources }));

  assets.sort((a, b) => a.filename.localeCompare(b.filename));
  return {
    ok: true,
    version: 1,
    created_at: createdAt,
    asset_count: assets.length,
    total_bytes: assets.reduce((sum, asset) => sum + asset.size, 0),
    assets,
    missing_references: missingReferences,
    invalid_references: invalidReferences,
    skipped_entries: skippedEntries.sort()
  };
}


/** Read the known database columns that may contain local upload URLs. */
export async function collectUploadAssetReferences(db) {
  if (!db || typeof db.all !== 'function') throw new TypeError('INVALID_UPLOAD_REFERENCE_DATABASE');
  const sources = [
    ['images', 'path'],
    ['images', 'optimized_webp'],
    ['images', 'optimized_avif'],
    ['games', 'img'],
    ['packs', 'img'],
    ['news', 'img'],
    ['tutorials', 'img'],
    ['free_content', 'thumbnail_url'],
    ['users', 'avatar_url'],
    ['club_badge_families', 'reference_image_url']
  ];
  const references = [];
  for (const [table, column] of sources) {
    const rows = await db.all(`SELECT id, ${column} AS url FROM ${table} WHERE ${column} IS NOT NULL AND ${column}<>''`);
    for (const row of rows || []) references.push({ url: row.url, source: `${table}.${column}`, entity_id: row.id });
  }
  const incentiveRows = await db.all("SELECT p.id, i.path, i.optimized_webp, i.optimized_avif FROM incentive_plans p JOIN images i ON i.id=p.image_id WHERE p.image_id IS NOT NULL");
  for (const row of incentiveRows || []) {
    for (const [column, url] of [['path', row.path], ['optimized_webp', row.optimized_webp], ['optimized_avif', row.optimized_avif]]) {
      if (url) references.push({ url, source: `incentive_plans.image_id->images.${column}`, entity_id: row.id });
    }
  }
  const settings = await db.all("SELECT `key` AS id, value AS url FROM site_settings WHERE value LIKE '%/uploads/%'");
  const visitSetting = (value, entityId) => {
    if (typeof value === 'string') {
      if (value.includes('/uploads/')) references.push({ url: value, source: 'site_settings.value', entity_id: entityId });
      return;
    }
    if (Array.isArray(value)) { for (const item of value) visitSetting(item, entityId); return; }
    if (value && typeof value === 'object') for (const item of Object.values(value)) visitSetting(item, entityId);
  };
  for (const row of settings || []) {
    let parsed = row.url;
    try { parsed = JSON.parse(String(row.url)); } catch {}
    visitSetting(parsed, row.id);
  }
  return references;
}
