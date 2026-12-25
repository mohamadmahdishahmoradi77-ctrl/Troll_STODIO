import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('download status UI exposes accessible live regions for games, tutorials and free resources', () => {
  assert.match(html, /id="gameDownloadStatus" role="status" aria-live="polite"/);
  assert.match(html, /id="tutorialDownloadStatus" role="status" aria-live="polite"/);
  assert.match(html, /id='freeContentDownloadStatus'/);
  assert.match(html, /function setDownloadStatus\(element,state,title,detail=''/);
});

test('downloads display preparation, start, success and failure states and preserve retry path', () => {
  assert.match(html, /Preparing download/);
  assert.match(html, /Download is starting/);
  assert.match(html, /Download request sent/);
  assert.match(html, /Download failed/);
  assert.match(html, /Try again/);
  assert.match(html, /button\.textContent='Try again'/);
  assert.match(html, /button\.textContent='Download again'/);
  assert.match(html, /window\.setTimeout\(\(\)=>URL\.revokeObjectURL\(url\),60000\)/);
});

test('game download buttons use internal API routes and do not reveal private source URLs', () => {
  assert.match(html, /gtApi\('\/games\/'\+encodeURIComponent\(item\.id\)\+'\/downloads'\)/);
  assert.match(html, /downloadProtectedFile\(row\.download_url/);
  assert.match(server, /app\.get\('\/api\/games\/:id\/downloads\/:downloadId',requireAuth/);
  assert.match(server, /streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.doesNotMatch(html, /href\s*=\s*item\.private_url/);
  assert.doesNotMatch(html, /href\s*=\s*item\.file_url/);
});

test('tutorial and free-content downloads use controlled requests instead of a direct navigation link', () => {
  assert.match(html, /downloadProtectedFile\(GT_API_BASE\+"\/tutorials\/"\+encodeURIComponent\(item\.id\)/);
  assert.match(html, /downloadProtectedFile\(item\.download_url/);
  assert.doesNotMatch(html, /a\.href=item\.download_url/);
});
