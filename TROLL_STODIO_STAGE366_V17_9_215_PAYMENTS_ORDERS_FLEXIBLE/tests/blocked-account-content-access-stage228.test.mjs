import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('blocked users are denied access before public or VIP content policy is evaluated',()=>{
 const server=read('server.js');
 assert.match(server,/if\(user&&user\.status!=='active'\)return false/);
});

test('pack contents endpoint rejects blocked sessions before exposing pack metadata',()=>{
 const server=read('server.js');
 assert.match(server,/app\.get\('\/api\/packs\/:id\/contents'[\s\S]*if\(user&&user\.status!=='active'\)return send\(res,403,'ACCOUNT_BLOCKED'\)/);
});

test('deleting a game snapshots paid-pack entitlements before removing relationships',()=>{
 const server=read('server.js');
 assert.match(server,/if\(type==='games'\)\{[\s\S]*INSERT INTO pack_content_entitlements[\s\S]*DELETE FROM pack_games WHERE game_id=\?/);
});

test('deleting a tutorial snapshots paid-pack entitlements and cleans up tutorial-pack join rows',()=>{
 const server=read('server.js');
 assert.match(server,/if\(type==='tutorials'\)\{[\s\S]*INSERT INTO pack_content_entitlements[\s\S]*DELETE FROM tutorial_packs WHERE tutorial_id=\?/);
});
