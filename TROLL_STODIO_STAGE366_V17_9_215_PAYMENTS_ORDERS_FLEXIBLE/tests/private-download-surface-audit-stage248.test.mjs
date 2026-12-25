import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const privateDownload = await readFile(new URL('../private-download.js', import.meta.url), 'utf8');

function section(start, end) {
  const a = server.indexOf(start);
  const b = server.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `route section not found: ${start}`);
  return server.slice(a, b);
}

test('games expose only internal download endpoints and stream bytes after current entitlement check', () => {
  const list = section("app.get('/api/games/:id/downloads'", "app.get('/api/games/:id/downloads/:downloadId'");
  const stream = section("app.get('/api/games/:id/downloads/:downloadId'", "app.get('/api/profile/packs/purchased'");
  assert.match(list, /requireAuth/);
  assert.match(list, /SELECT id,label FROM game_downloads/);
  assert.match(list, /download_url:`\/api\/games\//);
  assert.doesNotMatch(list, /private_url|res\.redirect/);
  assert.match(stream, /canDownloadGameForUser\(req\.user,game,req\)/);
  assert.match(stream, /streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.match(stream, /Cache-Control','no-store, private/);
  assert.doesNotMatch(stream, /res\.redirect/);
});

test('tutorial downloads require authentication, published status, and download access before proxying', () => {
  const route = section("app.get('/api/tutorials/:id/download'", "app.get('/api/profile/packs/purchased'");
  assert.match(route, /requireAuth/);
  assert.match(route, /tutorial\.status!=='published'/);
  assert.match(route, /canAccessContent\(req,'tutorials',tutorial,'download'\)/);
  assert.match(route, /parsePrivateDownloadUrl\(tutorial\.private_url\)/);
  assert.match(route, /streamPrivateDownload\(tutorial\.private_url,req,res\)/);
  assert.doesNotMatch(route, /res\.redirect|res\.json\(.*private_url/);
});

test('free-content download reveals only its internal endpoint and keeps stored URL in authenticated stream handler', () => {
  const detail = section("app.get('/api/free-content/:slug'", "app.get('/api/free-content/:slug/download'");
  const download = section("app.get('/api/free-content/:slug/download'", "app.get('/api/admin/free-content'");
  assert.match(detail, /const \{file_url,\.\.\.publicItem\}=item/);
  assert.match(detail, /download_url:file_url\?`\/api\/free-content\//);
  assert.doesNotMatch(detail, /file_url\s*:\s*item\.file_url/);
  assert.match(download, /requireAuth/);
  assert.match(download, /parsePrivateDownloadUrl\(item\.file_url\)/);
  assert.match(download, /streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.doesNotMatch(download, /res\.redirect/);
});

test('public catalogue sanitizer strips source URLs before any role-specific return', () => {
  const start = server.indexOf('async function sanitizeContentForViewer');
  const end = server.indexOf('async function visibleContentPage', start);
  const fn = server.slice(start, end);
  assert.match(fn, /delete out\.link;delete out\.download_url;delete out\.delivery_url;delete out\.file_url;delete out\.private_url/);
  assert.ok(fn.indexOf('delete out.private_url') < fn.indexOf("if(user?.status==='active'&&['owner','admin'].includes(user.role))return out"));
  assert.doesNotMatch(index, /a\.href\s*=\s*item\.(?:private_url|file_url|link)/);
});

test('upstream redirects are revalidated and never copied into the browser response', () => {
  assert.match(privateDownload, /resolvePublicAddress\(url\)/);
  assert.match(privateDownload, /streamPrivateDownload\(next\.href, req, res, redirects \+ 1\)/);
  assert.match(privateDownload, /redirects > 3/);
  assert.doesNotMatch(privateDownload, /res\.redirect\(/);
  assert.match(privateDownload, /Content-Disposition/);
});
