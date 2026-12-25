import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

test('public free-content detail never returns the stored file URL', () => {
  assert.match(server, /const \{file_url,\.\.\.publicItem\}=item/);
  assert.match(server, /download_url:file_url\?`\/api\/free-content\/\$\{encodeURIComponent\(item\.slug\)\}\/download`:null/);
});

test('free-content downloads require authentication, active account and private proxy delivery', () => {
  const start = server.indexOf("app.get('/api/free-content/:slug/download',requireAuth");
  const end = server.indexOf("app.get('/api/admin/free-content'", start);
  assert.ok(start >= 0 && end > start, 'protected free-content download route must exist');
  const route = server.slice(start, end);
  assert.match(route, /req\.user\.status!=='active'/);
  assert.match(route, /parsePrivateDownloadUrl\(item\.file_url\)/);
  assert.match(route, /streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.doesNotMatch(route, /res\.redirect\(/);
});

test('free-content UI points only at the internal delivery URL', () => {
  assert.match(html, /downloadProtectedFile\(item\.download_url/);
  assert.match(html, /button\.textContent='Download resource'/);
  assert.doesNotMatch(html, /a\.href=item\.file_url/);
});
