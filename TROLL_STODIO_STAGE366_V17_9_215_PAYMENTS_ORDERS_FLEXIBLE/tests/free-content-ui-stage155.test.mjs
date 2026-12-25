import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
test('free content is reachable from primary and footer navigation', () => {
  assert.match(html, /data-page="free-content">Free content/);
  assert.match(html, /href="#free-content" data-page="free-content">Free content/);
  assert.match(html, /id="page-free-content" data-page-name="free-content"/);
});
test('catalogue UI includes search, category filter, pagination and detail return', () => {
  for (const id of ['freeContentSearch','freeContentCategory','freeContentSearchBtn','freeContentGrid','freeContentLoadMore','freeContentDetailView','freeContentBack']) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /fetch\('\/api\/free-content\?/);
  assert.match(html, /fetch\('\/api\/free-content\/'\+encodeURIComponent\(slug\)/);
});
test('public detail renders text safely and uses only an internal download endpoint', () => {
  assert.match(html, /freeContentDetailBody'\)\.textContent=item\.content/);
  assert.match(html, /downloadProtectedFile\(item\.download_url/);
  assert.match(html, /button\.textContent='Download resource'/);
  assert.match(html, /id='freeContentDownloadStatus'/);
  assert.doesNotMatch(html, /a\.href=item\.file_url/);
  assert.match(server, /download_url:file_url\?`\/api\/free-content\//);
  assert.match(server, /app\.get\('\/api\/free-content\/:slug\/download',requireAuth/);
  assert.match(server, /return streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.match(server, /status='published'/);
});
test('page navigation triggers catalogue loading', () => {
  assert.match(html, /name==="free-content"\).*loadFreeContent\(true\)/);
});
