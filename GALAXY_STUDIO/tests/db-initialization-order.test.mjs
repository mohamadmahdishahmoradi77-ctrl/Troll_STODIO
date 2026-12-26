import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../db.js', import.meta.url), 'utf8');

test('achievement seed runs only after the exported database API is initialized', () => {
  const apiDeclaration = source.indexOf('export const db={');
  const apiEnd = source.indexOf('};', apiDeclaration);
  const seedLoop = source.indexOf('for(const [code,name,description,icon] of achievementSeed)');
  assert.notEqual(apiDeclaration, -1, 'database API declaration exists');
  assert.notEqual(apiEnd, -1, 'database API object closes');
  assert.notEqual(seedLoop, -1, 'achievement seed loop exists');
  assert.ok(seedLoop > apiEnd, 'seed loop must run after the db object is initialized');
  assert.match(source, /CREATE TABLE IF NOT EXISTS achievements/);
});
