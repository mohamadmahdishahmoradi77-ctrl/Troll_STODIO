import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const unified = await readFile(new URL('../gt-unified.js', import.meta.url), 'utf8');

test('game access endpoint does not return stored delivery URLs without a real delivery implementation', () => {
  const start = server.indexOf("app.get('/api/games/:id/access'");
  const end = server.indexOf('// Voting requires an authenticated account.', start);
  assert.ok(start >= 0 && end > start, 'game access endpoint must exist');
  const route = server.slice(start, end);
  assert.match(route, /ownsGame\(u\.id,g\.id\)/);
  assert.match(route, /delivery_url:null/);
  assert.doesNotMatch(route, /SELECT\s+link\s+FROM\s+(games|packs)/);
});

test('frontend opens only a server-returned delivery URL and otherwise navigates to the related pack', () => {
  assert.match(unified, /const delivery=access\.owned\?safeExternalUrl\(access\.delivery_url\):''/);
  assert.match(unified, /if\(a\.packId\)\{goPackFromGame\(a\.packId\);return\}/);
  assert.doesNotMatch(unified, /fetch\(['"]\/uploads\/.*download/i);
});
