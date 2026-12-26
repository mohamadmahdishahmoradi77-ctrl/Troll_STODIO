import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('durable entitlement ledger stores user, content, source pack, payment order and timestamp',()=>{
 const db=read('db.js'),migration=read('migrations/019_pack_content_entitlements.sql');
 assert.match(db,/CREATE TABLE IF NOT EXISTS pack_content_entitlements/);
 assert.match(db,/PRIMARY KEY\(user_id,content_type,content_id,source_pack_id\)/);
 assert.match(migration,/CREATE TABLE IF NOT EXISTS pack_content_entitlements/);
 assert.match(migration,/ALTER TABLE games ADD COLUMN access_mode/);
});

test('successful gateway transition snapshots pack games and tutorials in the same transaction',()=>{
 const server=read('server.js');
 assert.match(server,/const transition = await db\.transaction\(async tx =>/);
 assert.match(server,/await grantPackContentEntitlements\(tx,order\.user_id,order\.item_id,order\.id\)/);
 assert.match(server,/content_type,content_id,source_pack_id,payment_order_id,granted_at/);
});

test('removing a tutorial from its pack snapshots existing buyers before replacing links',()=>{
 const server=read('server.js');
 assert.match(server,/previousTutorialPacks=.*SELECT pack_id FROM tutorial_packs WHERE tutorial_id/);
 assert.match(server,/for\(const oldLink of previousTutorialPacks\)await tx\.run\([\s\S]*content_type,content_id,source_pack_id/);
});

test('removing a game from a paid pack keeps pack access mode and snapshots existing owners',()=>{
 const server=read('server.js');
 assert.match(server,/if\(Number\(pack\?\.price\|\|0\)>0\)await tx\.run\("UPDATE games SET access_mode='pack'/);
 assert.match(server,/SELECT 1 FROM pack_content_entitlements WHERE user_id=\? AND content_type='game' AND content_id=\?/);
 assert.match(server,/if\(game\.access_mode==='pack'\)return false/);
});

test('admin game editor allows explicit public or pack-restricted download access',()=>{
 const admin=read('admin.html');
 assert.match(admin,/Download access/);
 assert.match(admin,/Pack entitlement required/);
 assert.match(admin,/body\.access_mode=mode/);
});

test('backup snapshots include ownership, entitlement and private download tables',()=>{
 const server=read('server.js');
 for(const table of ['tutorial_packs','pack_ownership','pack_content_entitlements','game_downloads'])assert.match(server,new RegExp("'"+table+"'"));
});
