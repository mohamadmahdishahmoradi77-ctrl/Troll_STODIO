import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildUploadAssetManifest, normalizeUploadReference } from '../upload-asset-manifest.js';

test('upload reference normalization accepts only a safe local uploads path', () => {
  assert.equal(normalizeUploadReference('/uploads/game-cover.webp'), 'game-cover.webp');
  assert.equal(normalizeUploadReference('/uploads/game-cover.webp?v=2'), 'game-cover.webp');
  for (const value of ['https://example.com/a.webp', '//example.com/a.webp', '/uploads/../secret', '/uploads/a/../b', '/uploads/a\\b', '/uploads/a.webp#x', 'uploads/a.webp']) {
    assert.equal(normalizeUploadReference(value), null, String(value));
  }
});

test('manifest hashes regular files, links references, and marks unreferenced files without deleting anything', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-upload-manifest-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const usedBytes = Buffer.from('image-used');
  const orphanBytes = Buffer.from('image-orphan');
  fs.writeFileSync(path.join(root, 'used.webp'), usedBytes);
  fs.writeFileSync(path.join(root, 'orphan.webp'), orphanBytes);
  fs.writeFileSync(path.join(root, 'notes.txt'), 'not-an-image-but-still-an-upload-file');
  const outside = path.join(os.tmpdir(), `gt-upload-outside-${process.pid}.txt`);
  fs.writeFileSync(outside, 'outside');
  try { fs.symlinkSync(outside, path.join(root, 'linked.webp')); } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error;
  }

  const manifest = buildUploadAssetManifest(root, [
    { url: '/uploads/used.webp?cache=1', source: 'games.img', entity_id: 'game-1' },
    { url: '/uploads/missing.webp', source: 'packs.img', entity_id: 'pack-1' },
    { url: 'https://cdn.example.com/remote.webp', source: 'news.img', entity_id: 'news-1' },
    { url: '/uploads/../unsafe.webp', source: 'users.avatar_url', entity_id: 'user-2' }
  ], { createdAt: '2026-10-31T00:00:00.000Z' });

  assert.equal(manifest.ok, true);
  assert.equal(manifest.asset_count, 3);
  const used = manifest.assets.find(asset => asset.filename === 'used.webp');
  assert.equal(used.sha256, crypto.createHash('sha256').update(usedBytes).digest('hex'));
  assert.deepEqual(used.referenced_by, [{ source: 'games.img', entity_id: 'game-1' }]);
  assert.equal(manifest.assets.find(asset => asset.filename === 'orphan.webp').orphan_candidate, true);
  assert.equal(manifest.assets.find(asset => asset.filename === 'notes.txt').orphan_candidate, true);
  assert.deepEqual(manifest.missing_references, [{ filename: 'missing.webp', referenced_by: [{ source: 'packs.img', entity_id: 'pack-1' }] }]);
  assert.equal(manifest.invalid_references.length, 1, 'only malformed local uploads paths are invalid');
  assert.equal(fs.existsSync(path.join(root, 'orphan.webp')), true, 'manifest generation must be read-only');
  assert.equal(fs.existsSync(outside), true);
});

test('manifest rejects missing or symlinked upload roots', () => {
  const missing = path.join(os.tmpdir(), `gt-upload-missing-${process.pid}-${Date.now()}`);
  assert.equal(buildUploadAssetManifest(missing).error, 'UPLOAD_DIRECTORY_UNAVAILABLE');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gt-upload-root-'));
  const link = `${root}-link`;
  try {
    fs.symlinkSync(root, link, 'dir');
    assert.equal(buildUploadAssetManifest(link).error, 'INVALID_UPLOAD_DIRECTORY');
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) throw error;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    try { fs.unlinkSync(link); } catch {}
  }
});
