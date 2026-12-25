import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('game ownership status checks durable entitlement before current pack links',()=>{
 const server=read('server.js');
 assert.match(server,/async function ownsGame\(userId,gameId\)[\s\S]*pack_content_entitlements WHERE user_id=\? AND content_type='game' AND content_id=\?/);
});

test('legacy bot draft creation grants pack access to existing owners when linking a game',()=>{
 const server=read('server.js');
 assert.match(server,/if\(type==='games'&&values\.pack\)\{[\s\S]*pack_content_entitlements[\s\S]*po\.pack_id=\?/);
});

test('legacy bot draft editing no longer deletes every game-to-pack relationship',()=>{
 const server=read('server.js');
 assert.doesNotMatch(server,/if\(type==='games'&&Object\.hasOwn\(values,'pack'\)\)\{\s*await tx\.run\('DELETE FROM pack_games WHERE game_id=\?'\)/);
 assert.match(server,/const primary=await tx\.get\('SELECT pack_id FROM pack_games WHERE game_id=\? ORDER BY pack_id LIMIT 1'/);
});

test('legacy bot game edits snapshot entitlements when adding a game to a pack',()=>{
 const server=read('server.js');
 assert.match(server,/if\(type==='games'&&Object\.hasOwn\(values,'pack'\)\)\{[\s\S]*INSERT INTO pack_games[\s\S]*pack_content_entitlements/);
});
