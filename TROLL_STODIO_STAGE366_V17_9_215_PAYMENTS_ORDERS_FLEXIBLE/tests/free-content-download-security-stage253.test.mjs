import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('public free-content detail never serializes the stored file URL', () => {
  const start = server.indexOf("app.get('/api/free-content/:slug'");
  const end = server.indexOf("app.get('/api/free-content/:slug/download'", start);
  assert.ok(start >= 0 && end > start, 'public detail and download routes must exist');
  const body = server.slice(start, end);
  assert.match(body, /SELECT[\s\S]*?content_type,file_url,thumbnail_url/);
  assert.match(body, /const \{file_url,\.\.\.publicItem\}=item/);
  assert.match(body, /download_url:file_url\?`\/api\/free-content\//);
  assert.doesNotMatch(body, /res\.json\(item\)/);
  assert.doesNotMatch(body, /res\.json\(\{[^}]*\bfile_url\s*:/);
});

test('free-content download route requires authentication and published content', () => {
  const start = server.indexOf("app.get('/api/free-content/:slug/download'");
  const end = server.indexOf("app.get('/api/admin/free-content'", start);
  assert.ok(start >= 0 && end > start, 'download route must exist');
  const body = server.slice(start, end);
  assert.match(body, /requireAuth/);
  assert.match(body, /status='published'/);
  assert.match(body, /if\(req\.user\.status!=='active'\)return send\(res,403,'ACCOUNT_RESTRICTED'\)/);
});

test('free-content download validates the private destination and streams without redirecting', () => {
  const start = server.indexOf("app.get('/api/free-content/:slug/download'");
  const end = server.indexOf("app.get('/api/admin/free-content'", start);
  const body = server.slice(start, end);
  assert.match(body, /parsePrivateDownloadUrl\(item\.file_url\)/);
  assert.match(body, /Cache-Control','no-store, private/);
  assert.match(body, /streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.doesNotMatch(body, /res\.redirect\(item\.file_url\)/);
});

test('public free-content list selects only display fields and excludes file_url', () => {
  const start = server.indexOf("app.get('/api/free-content',");
  const end = server.indexOf("app.get('/api/free-content/:slug'", start);
  assert.ok(start >= 0 && end > start, 'public list route must exist');
  const body = server.slice(start, end);
  assert.match(body, /SELECT id,title,slug,description,category,content_type,thumbnail_url/);
  assert.doesNotMatch(body, /SELECT[^;]*file_url/);
});
