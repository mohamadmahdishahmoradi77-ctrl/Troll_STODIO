import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const db = await readFile(new URL('../db.js', import.meta.url), 'utf8');
const ui = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const migration = await readFile(new URL('../migrations/021_private_tutorial_downloads.sql', import.meta.url), 'utf8');

test('tutorial private file URL is persisted only in the server-side tutorial record and validated as HTTPS', () => {
  assert.match(server, /tutorials:\['id','title','content','category','img','published_at','status','access_mode','private_url'\]/);
  assert.match(server, /if\(type==='tutorials'&&b\.private_url!==undefined\)/);
  assert.match(server, /parsePrivateDownloadUrl\(raw\)/);
  assert.match(server, /INVALID_PRIVATE_TUTORIAL_URL/);
  assert.match(db, /private_url VARCHAR\(2000\) NULL/);
  assert.match(db, /ALTER TABLE tutorials ADD COLUMN IF NOT EXISTS private_url VARCHAR\(2000\) NULL/);
  assert.match(db, /if\(!cols\.some\(c=>c\.name==='private_url'\)\)sqlite\.exec\('ALTER TABLE tutorials ADD COLUMN private_url TEXT NULL'\)/);
  assert.match(migration, /TABLE_NAME='tutorials' AND COLUMN_NAME='private_url'/);
});

test('tutorial download endpoint authenticates, checks access, and streams without redirecting the stored URL', () => {
  const start = server.indexOf("app.get('/api/tutorials/:id/download',requireAuth");
  const end = server.indexOf("app.get('/api/profile/packs/purchased'", start);
  assert.ok(start >= 0 && end > start);
  const route = server.slice(start, end);
  assert.match(route, /status!=='published'/);
  assert.match(route, /canAccessContent\(req,'tutorials',tutorial,'download'\)/);
  assert.match(route, /streamPrivateDownload\(tutorial\.private_url,req,res\)/);
  assert.doesNotMatch(route, /res\.redirect/);
});

test('public tutorial APIs expose only a download-available flag, not the private URL', () => {
  const sanitizerStart = server.indexOf('async function sanitizeContentForViewer');
  const sanitizerEnd = server.indexOf('async function visibleContentPage', sanitizerStart);
  const sanitizer = server.slice(sanitizerStart, sanitizerEnd);
  assert.match(sanitizer, /out\.download_available=Boolean\(row\.private_url&&await canAccessContent\(req,'tutorials',row,'download'\)\)/);
  assert.match(sanitizer, /delete out\.private_url/);
  const packStart = server.indexOf("app.get('/api/packs/:id/contents'");
  const packEnd = server.indexOf("app.get('/api/packs/:id/rating'", packStart);
  const packRoute = server.slice(packStart, packEnd);
  assert.match(packRoute, /download_available:Boolean\(downloadAllowed&&tutorial\.private_url\)/);
  assert.doesNotMatch(packRoute, /entry\.private_url\s*=/);
});

test('tutorial editor supports multiple pack associations, access mode and a private HTTPS URL field', () => {
  assert.match(ui, /id="tutorialPacks" multiple/);
  assert.match(ui, /id="tutorialAccessMode"/);
  assert.match(ui, /id="tutorialPrivateUrl" type="url"/);
  assert.match(ui, /body\.pack_ids=\[\.\.\.\$\("#tutorialPacks"\)\.selectedOptions\]/);
  assert.match(ui, /body\.private_url=\$\("#tutorialPrivateUrl"\)\.value\.trim\(\)/);
  assert.match(ui, /\/tutorials\/"\+encodeURIComponent\(item\.id\)\+"\/download/);
  assert.doesNotMatch(ui, /href=\"\$\{esc\(item\?\.private_url/);
});
