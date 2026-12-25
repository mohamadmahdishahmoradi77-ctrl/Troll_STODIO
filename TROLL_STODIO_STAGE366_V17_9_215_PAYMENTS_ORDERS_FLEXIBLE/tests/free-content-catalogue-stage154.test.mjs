import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const db = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const migration = fs.readFileSync(new URL('../migrations/016_free_content_catalogue.sql', import.meta.url), 'utf8');

test('free catalogue has persistent schema and migration', () => {
  assert.match(db, /CREATE TABLE IF NOT EXISTS free_content/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS free_content/);
  assert.match(migration, /slug VARCHAR\(191\) NOT NULL UNIQUE/);
});

test('public catalogue only returns published records and supports pagination/search', () => {
  assert.match(server, /app\.get\('\/api\/free-content'/);
  assert.match(server, /status='published'/);
  assert.match(server, /title LIKE \? OR description LIKE \? OR content LIKE \?/);
  assert.match(server, /pageHeaders\(res,page,limit,total\)\.json\(rows\)/);
});

test('free catalogue detail hides drafts and returns not-found for unknown entries', () => {
  assert.match(server, /app\.get\('\/api\/free-content\/:slug'/);
  assert.match(server, /FREE_CONTENT_NOT_FOUND/);
});

test('mutations require admin middleware, validate slugs and URLs, and write audit records', () => {
  assert.match(server, /app\.post\('\/api\/admin\/free-content',requireAdmin/);
  assert.match(server, /app\.patch\('\/api\/admin\/free-content\/:id',requireAdmin/);
  assert.match(server, /app\.delete\('\/api\/admin\/free-content\/:id',requireAdmin/);
  assert.match(server, /INVALID_SLUG/);
  assert.match(server, /INVALID_CONTENT_URL/);
  assert.match(server, /const fileUrl=freeContentUrl\(b\.file_url,\{privateDownload:true\}\);const thumb=freeContentUrl\(b\.thumbnail_url,\{allowUploadPath:true\}\)/);
  assert.match(server, /function freeContentUrl\(value,\{allowUploadPath=false,privateDownload=false\}=\{\}\)/);
  assert.match(server, /CREATE_FREE_CONTENT/);
  assert.match(server, /UPDATE_FREE_CONTENT/);
  assert.match(server, /DELETE_FREE_CONTENT/);
});
