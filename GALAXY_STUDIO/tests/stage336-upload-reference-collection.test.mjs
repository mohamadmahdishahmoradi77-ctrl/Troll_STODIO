import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { collectUploadAssetReferences } from '../upload-asset-manifest.js';
import { readFile } from 'node:fs/promises';

test('collector reads all known content, profile, image and settings upload references', async () => {
  const calls = [];
  const db = { all: async sql => {
    calls.push(sql);
    if (sql.includes('FROM images') && sql.includes('optimized_webp')) return [{ id: 'img-1', url: '/uploads/a.webp' }];
    if (sql.includes('FROM images') && sql.includes('optimized_avif')) return [{ id: 'img-1', url: '/uploads/a.avif' }];
    if (sql.includes('FROM images')) return [{ id: 'img-1', url: '/uploads/a-original.webp' }];
    if (sql.includes('FROM games')) return [{ id: 'game-1', url: '/uploads/game.webp' }];
    if (sql.includes('FROM packs')) return [{ id: 'pack-1', url: '/uploads/pack.webp' }];
    if (sql.includes('FROM news')) return [{ id: 'news-1', url: '/uploads/news.webp' }];
    if (sql.includes('FROM tutorials')) return [{ id: 'tutorial-1', url: '/uploads/tutorial.webp' }];
    if (sql.includes('FROM free_content')) return [{ id: 'free-1', url: '/uploads/free.webp' }];
    if (sql.includes('FROM users')) return [{ id: 'user-1', url: '/uploads/avatar.webp' }];
    if (sql.includes('FROM club_badge_families')) return [{ id: 'legendary', url: '/uploads/badge.webp' }];
    if (sql.includes('JOIN images')) return [{ id: 'plan-1', path: '/uploads/plan.webp', optimized_webp: null, optimized_avif: null }];
    if (sql.includes('FROM site_settings')) return [{ id: 'site-branding', url: JSON.stringify({ logo: '/uploads/logo.webp', icon: '/uploads/site-icon.webp' }) }];
    return [];
  } };
  const refs = await collectUploadAssetReferences(db);
  assert.equal(calls.length, 12);
  assert.ok(refs.some(ref => ref.source === 'games.img' && ref.entity_id === 'game-1'));
  assert.ok(refs.some(ref => ref.source === 'free_content.thumbnail_url'));
  assert.ok(refs.some(ref => ref.source === 'users.avatar_url'));
  assert.ok(refs.some(ref => ref.source === 'incentive_plans.image_id->images.path'));
  assert.ok(refs.some(ref => ref.source === 'site_settings.value' && ref.url === '/uploads/logo.webp'));
  assert.ok(refs.some(ref => ref.source === 'site_settings.value' && ref.url === '/uploads/site-icon.webp'));
});

test('manifest endpoint is owner-only and resolves database references before inventory', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  const start = server.indexOf("app.get('/api/admin/backups/assets-manifest'");
  const end = server.indexOf('\n', start);
  const route = server.slice(start, end);
  assert.match(route, /requireOwner/);
  assert.match(route, /collectUploadAssetReferences\(db\)/);
  assert.match(route, /buildUploadAssetManifest\(UPLOAD_DIR,references\)/);
  assert.match(route, /send\(res,503,manifest\.error\)/);
});
