import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const privateDownload = await readFile(new URL('../private-download.js', import.meta.url), 'utf8');

function route(start, end) {
  const a = server.indexOf(start);
  const b = server.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `route boundaries must exist: ${start}`);
  return server.slice(a, b);
}

test('game download list exposes only an internal route and requires authorization on the byte stream', () => {
  const list = route("app.get('/api/games/:id/downloads'", "app.get('/api/games/:id/downloads/:downloadId'");
  const stream = route("app.get('/api/games/:id/downloads/:downloadId'", "app.get('/api/profile/packs/purchased'");
  assert.match(list, /requireAuth/);
  assert.match(list, /SELECT id,label FROM game_downloads/);
  assert.match(list, /download_url:`\/api\/games\//);
  assert.doesNotMatch(list, /private_url|res\.redirect/);
  assert.match(stream, /requireAuth/);
  assert.match(stream, /canDownloadGameForUser\(req\.user,game,req\)/);
  assert.match(stream, /streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.doesNotMatch(stream, /res\.redirect/);
});

test('public free-content detail strips the stored URL and returns only an internal download endpoint', () => {
  const detail = route("app.get('/api/free-content/:slug'", "app.get('/api/free-content/:slug/download'");
  const download = route("app.get('/api/free-content/:slug/download'", "app.get('/api/admin/free-content'");
  assert.match(detail, /const \{file_url,\.\.\.publicItem\}=item/);
  assert.match(detail, /download_url:file_url\?`\/api\/free-content\//);
  assert.doesNotMatch(detail, /res\.json\(item\)|file_url\s*:\s*item\.file_url/);
  assert.match(download, /requireAuth/);
  assert.match(download, /req\.user\.status!=='active'/);
  assert.match(download, /parsePrivateDownloadUrl\(item\.file_url\)/);
  assert.match(download, /streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.doesNotMatch(download, /res\.redirect/);
});

test('pack contents and public tutorial/catalogue routes do not include raw pack/tutorial source URLs', () => {
  const packContents = route("app.get('/api/packs/:id/contents'", "app.get('/api/packs/:id/rating'");
  const tutorials = route("app.get('/api/content/:type'", "app.get('/api/games/search'");
  assert.match(packContents, /SELECT id,name,short,description,img,price,status,access_level FROM packs/);
  assert.match(packContents, /SELECT g\.id,g\.name,g\.short_description,g\.description,g\.img[^\n]*access_level/);
  assert.match(packContents, /SELECT t\.id,t\.title,t\.description,t\.content,t\.category,t\.img[^\n]*private_url/);
  assert.match(packContents, /download_available:Boolean\(downloadAllowed&&tutorial\.private_url\)/);
  assert.doesNotMatch(packContents, /entry\.private_url\s*=|res\.redirect/);
  assert.match(tutorials, /sanitizeContentForViewer\(req,'tutorials',full\)/);
  assert.match(server, /delete out\.link;delete out\.download_url;delete out\.delivery_url/);
  assert.doesNotMatch(index, /a\.href\s*=\s*item\.file_url/);
});

test('private stream follows only validated HTTPS destinations and does not emit upstream Location headers', () => {
  assert.match(privateDownload, /url\.protocol !== 'https:'/);
  assert.match(privateDownload, /resolvePublicAddress\(url\)/);
  assert.match(privateDownload, /streamPrivateDownload\(next\.href, req, res, redirects \+ 1\)/);
  assert.match(privateDownload, /redirects > 3/);
  assert.match(privateDownload, /Content-Disposition/);
  assert.doesNotMatch(privateDownload, /res\.redirect\(/);
});
