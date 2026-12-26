import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const rubika = await readFile(new URL('../rubika-bot.js', import.meta.url), 'utf8');
const telegram = await readFile(new URL('../telegram-bot.js', import.meta.url), 'utf8');

function routeSlice(startMarker, endMarker) {
  const start = server.indexOf(startMarker);
  const end = server.indexOf(endMarker, start + startMarker.length);
  assert.ok(start >= 0 && end > start, `route range exists: ${startMarker}`);
  return server.slice(start, end);
}

test('public catalog and game search use the shared access-aware sanitizer', () => {
  assert.match(routeSlice("app.get('/api/content/:type'", "app.get('/api/games/search'"), /visibleContentPage\(/);
  assert.match(routeSlice("app.get('/api/games/search'", "app.get('/api/games/filters'"), /visibleContentPage\(req,'games'/);
  assert.match(routeSlice("app.get('/api/search'", "async function canAccessContent"), /visibleContentPage\(req,'games'/);
  assert.match(routeSlice("app.get('/api/search'", "async function canAccessContent"), /visibleContentPage\(req,'packs'/);
  assert.match(routeSlice("app.get('/api/search'", "async function canAccessContent"), /visibleContentPage\(req,'news'/);
  assert.match(routeSlice("app.get('/api/search'", "async function canAccessContent"), /visibleContentPage\(req,'tutorials'/);
});

test('favorite and recently-viewed APIs sanitize complete content rows after visibility filtering', () => {
  assert.match(routeSlice("app.get('/api/favorites'", "app.get('/api/favorites/status/"), /sanitizeContentForViewer/);
  assert.match(routeSlice("app.get('/api/profile/recently-viewed'", "app.post('/api/games/:id/view'"), /sanitizeContentForViewer/);
});

test('bot-facing content queries select only public rows and do not return stored link fields', () => {
  for (const source of [rubika, telegram]) {
    assert.match(source, /FROM games WHERE status='published' AND access_level='public'/);
    assert.match(source, /FROM packs WHERE status='published' AND access_level='public'/);
    assert.doesNotMatch(source, /SELECT \* FROM (games|packs)/);
    assert.doesNotMatch(source, /SELECT [^\n]*\blink\b[^\n]* FROM (games|packs)/);
  }
});
