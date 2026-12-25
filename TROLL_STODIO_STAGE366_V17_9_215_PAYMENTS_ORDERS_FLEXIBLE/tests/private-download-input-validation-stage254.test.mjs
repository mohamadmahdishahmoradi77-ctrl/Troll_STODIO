import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('game download creation uses the same private URL validator as delivery', () => {
  const start = server.indexOf("app.post('/api/admin/games/:gameId/downloads'");
  const end = server.indexOf("app.delete('/api/admin/games/:gameId/downloads/:downloadId'", start);
  assert.ok(start >= 0 && end > start);
  const route = server.slice(start, end);
  assert.match(route, /parsePrivateDownloadUrl\(rawUrl\)/);
  assert.match(route, /if\(!label\|\|!parsed\)return send\(res,422,'INVALID_DOWNLOAD_URL'\)/);
});

test('free-content create and update validate file destinations with private download policy', () => {
  const createStart = server.indexOf("app.post('/api/admin/free-content'");
  const patchStart = server.indexOf("app.patch('/api/admin/free-content/:id'");
  const deleteStart = server.indexOf("app.delete('/api/admin/free-content/:id'");
  assert.ok(createStart >= 0 && patchStart > createStart && deleteStart > patchStart);
  assert.match(server.slice(createStart, patchStart), /freeContentUrl\(b\.file_url,\{privateDownload:true\}\)/);
  assert.match(server.slice(patchStart, deleteStart), /freeContentUrl\(b\.file_url,\{privateDownload:true\}\)/);
});

test('private file URL policy is not accidentally applied to thumbnail URLs', () => {
  assert.match(server, /freeContentUrl\(b\.thumbnail_url,\{allowUploadPath:true\}\)/);
  assert.match(server, /if\(privateDownload\)\{const parsed=parsePrivateDownloadUrl\(v\);return parsed\?parsed\.href:undefined;\}/);
});
