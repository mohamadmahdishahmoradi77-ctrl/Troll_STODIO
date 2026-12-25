import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
function section(startText, endText) {
  const start = server.indexOf(startText);
  const end = server.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, `missing section: ${startText}`);
  return server.slice(start, end);
}

test('game download URL creation validates and stores normalized private destinations', () => {
  const body = section("app.post('/api/admin/games/:gameId/downloads',requireAdmin", "app.delete('/api/admin/games/:gameId/downloads/:downloadId'");
  assert.match(body, /parsePrivateDownloadUrl\(rawUrl\)/);
  assert.match(body, /if\(!label\|\|!parsed\)return send\(res,422,'INVALID_DOWNLOAD_URL'\)/);
  assert.match(body, /parsed\.href/);
  assert.doesNotMatch(body, /INSERT INTO game_downloads[^;]*rawUrl/);
});

test('tutorial private URLs are validated on update and pack response exposes only a boolean', () => {
  const admin = section("app.post('/api/admin/content/:type',requireAdmin", "app.delete('/api/admin/content/:type/:id'");
  assert.match(admin, /type==='tutorials'&&b\.private_url!==undefined/);
  assert.match(admin, /parsePrivateDownloadUrl\(raw\)/);
  const pack = section("app.get('/api/packs/:id/contents'", "app.get('/api/packs/:id/rating'");
  assert.match(pack, /download_available:Boolean\(downloadAllowed&&tutorial\.private_url\)/);
  assert.doesNotMatch(pack, /entry\.private_url\s*=|res\.json\([^\n]*private_url/);
});

test('public content sanitizer strips every stored download/source URL before role-specific return', () => {
  const sanitize = section('async function sanitizeContentForViewer', 'async function visibleContentPage');
  const deletion = sanitize.indexOf('delete out.link;delete out.download_url;delete out.delivery_url;delete out.file_url;delete out.private_url');
  const privilegedReturn = sanitize.indexOf("if(user?.status==='active'&&['owner','admin'].includes(user.role))return out");
  assert.ok(deletion >= 0 && privilegedReturn > deletion);
});

test('public game download catalogue contains opaque internal URLs only', () => {
  const route = section("app.get('/api/games/:id/downloads',requireAuth", "app.get('/api/games/:id/downloads/:downloadId'");
  assert.match(route, /SELECT id,label FROM game_downloads/);
  assert.match(route, /download_url:`\/api\/games\//);
  assert.doesNotMatch(route, /private_url|res\.redirect/);
});
