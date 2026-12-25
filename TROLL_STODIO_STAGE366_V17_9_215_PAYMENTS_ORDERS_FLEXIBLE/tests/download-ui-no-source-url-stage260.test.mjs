import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');

function section(source, startText, endText) {
  const start = source.indexOf(startText);
  const end = source.indexOf(endText, start);
  assert.ok(start >= 0 && end > start, `missing section: ${startText}`);
  return source.slice(start, end);
}

test('game and pack public catalogues never expose legacy source URLs, including to staff sessions', () => {
  const sanitizer = section(server, 'async function sanitizeContentForViewer', 'async function visibleContentPage');
  for (const field of ['link', 'download_url', 'delivery_url', 'file_url', 'private_url']) {
    assert.match(sanitizer, new RegExp(`delete out\\.${field};`));
  }
  const gameDownloads = section(server, "app.get('/api/games/:id/downloads',requireAuth", "app.get('/api/games/:id/downloads/:downloadId'");
  assert.match(gameDownloads, /SELECT id,label FROM game_downloads/);
  assert.match(gameDownloads, /download_url:`\/api\/games\//);
  assert.doesNotMatch(gameDownloads, /private_url|res\.redirect/);
});

test('tutorial download UI fetches a protected internal endpoint and downloads a blob rather than linking to the stored URL', () => {
  const ui = section(index, 'const downloadAction=$("#tutorialDownloadAction")', 'function ');
  assert.match(ui, /downloadProtectedFile\(GT_API_BASE\+"\/tutorials\/"\+encodeURIComponent\(item\.id\)\+"\/download"/);
  assert.match(index, /id="tutorialDownloadStatus" role="status" aria-live="polite"/);
  assert.match(index, /response\.blob\(\)/);
  assert.doesNotMatch(ui, /href\s*=\s*item\.(?:private_url|file_url|link)/);
});

test('game and pack content editor has no direct download URL field', () => {
  const form = section(index, 'modal(item?"Edit item":"Add item"', '$("#contentForm").onsubmit=');
  assert.doesNotMatch(form, /id="(?:gameDownloadUrl|packDownloadUrl|contentDownloadUrl)"/);
  assert.doesNotMatch(form, /href="\$\{esc\(item\?\.link/);
  assert.match(form, /Associated packs/);
});

test('free-content public detail returns only an internal endpoint and the download route streams server-side', () => {
  const detail = section(server, "app.get('/api/free-content/:slug',", "app.get('/api/free-content/:slug/download'");
  assert.match(detail, /const \{file_url,\.\.\.publicItem\}=item/);
  assert.match(detail, /download_url:file_url\?`\/api\/free-content\//);
  assert.doesNotMatch(detail, /res\.json\(\{[^}]*file_url\s*:/);
  const delivery = section(server, "app.get('/api/free-content/:slug/download',", "app.get('/api/admin/free-content'");
  assert.match(delivery, /streamPrivateDownload\(item\.file_url,req,res\)/);
  assert.doesNotMatch(delivery, /res\.redirect/);
});
