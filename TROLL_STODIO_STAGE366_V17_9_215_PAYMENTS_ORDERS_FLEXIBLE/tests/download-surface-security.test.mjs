import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('public content sanitizer never exposes stored download/delivery URLs, including to staff viewers', () => {
  const start = server.indexOf('async function sanitizeContentForViewer');
  const end = server.indexOf('async function visibleContentPage', start);
  assert.ok(start >= 0 && end > start, 'content sanitizer must exist');
  const body = server.slice(start, end);
  assert.match(body, /if\(user\?\.status==='active'&&\['owner','admin'\]\.includes\(user\.role\)\)return out/);
  assert.match(body, /delete out\.link;delete out\.download_url;delete out\.delivery_url/);
  assert.doesNotMatch(body, /row\.access_level!=='vip'\)return row/);
});

test('broken-link reports resolve the target URL server-side instead of trusting a client-supplied URL', () => {
  const start = server.indexOf("app.post('/api/broken-links'");
  const end = server.indexOf("app.get('/api/profile/reviews'", start);
  assert.ok(start >= 0 && end > start, 'broken-link route must exist');
  const body = server.slice(start, end);
  assert.match(body, /SELECT link FROM games WHERE id=\?/);
  assert.match(body, /SELECT link FROM packs WHERE id=\?/);
  assert.doesNotMatch(body, /req\.body\?\.url/);
});

test('backup download endpoint remains owner-only and uploaded files remain image-only', () => {
  assert.match(server, /app\.get\('\/api\/admin\/backups\/:id\/download',requireOwner/);
  assert.match(server, /fileFilter:\(_r,f,cb\)=>cb\(null,\['image\/png','image\/jpeg','image\/webp','image\/gif'\]\.includes\(f\.mimetype\)\)/);
});
