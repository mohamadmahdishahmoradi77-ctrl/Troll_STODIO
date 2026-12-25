import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ui = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('game editor allows selecting multiple packs and restores existing memberships', () => {
  assert.match(ui, /id="contentPack" multiple size="4"/);
  assert.match(ui, /Array\.isArray\(item\?\.pack_ids\)\?item\.pack_ids\.map\(String\)\.includes\(String\(p\.id\)\)/);
  assert.match(ui, /body\.pack_ids=\[\.\.\.\$\("#contentPack"\)\.selectedOptions\]\.map\(option=>option\.value\)/);
});

test('game editor submits the complete pack ID list while keeping the legacy primary pack field', () => {
  assert.match(ui, /body\.pack=body\.pack_ids\[0\]\|\|""/);
  assert.match(server, /const gamePackIds=type==='games'&&Array\.isArray\(b\.pack_ids\)/);
  assert.match(server, /for\(const pid of gamePackIds\)/);
  assert.match(server, /DELETE FROM pack_games WHERE game_id=\?/);
});
