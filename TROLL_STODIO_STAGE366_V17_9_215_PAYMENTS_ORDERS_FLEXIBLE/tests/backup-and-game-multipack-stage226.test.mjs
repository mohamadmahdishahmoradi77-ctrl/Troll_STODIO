import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('legacy backup payloads without newer tables remain structurally valid',async()=>{
 const {validateBackupPayload}=await import('../backup-validation.js');
 const allowed=['users','sessions','packs','pack_ownership','pack_content_entitlements'];
 assert.deepEqual(validateBackupPayload({version:1,tables:{users:[{id:'owner'}],sessions:[],packs:[]}},allowed),{ok:true});
});

test('restore clears tables omitted from an older backup and rebuilds ownership/entitlements from restored orders',()=>{
 const server=read('server.js');
 assert.match(server,/for\(const t of \[\.\.\.BACKUP_TABLES\]\.reverse\(\)\)\{if\(t!=='backups'\)await tx\.run\(`DELETE FROM \$\{t\}`\)\}/);
 assert.match(server,/INSERT INTO pack_games \(pack_id,game_id\) SELECT pack,id FROM games/);
 assert.match(server,/INSERT INTO pack_ownership \(user_id,pack_id,payment_order_id,purchased_at\) SELECT user_id,item_id,id,COALESCE\(paid_at,approved_at,created_at\) FROM orders/);
 assert.match(server,/INSERT INTO pack_content_entitlements \(user_id,content_type,content_id,source_pack_id,payment_order_id,granted_at\) SELECT po\.user_id,'game'/);
});

test('game editor selects existing packs, supports multiple links and None, and posts pack_ids',()=>{
 const admin=read('admin.html'),server=read('server.js');
 assert.match(admin,/Associated packs \(choose one or more\)/);
 assert.match(admin,/None \/ independent game/);
 assert.match(admin,/body\.pack_ids=select\?\[\.\.\.select\.selectedOptions\]/);
 assert.match(server,/const gamePackIds=type==='games'&&Array\.isArray\(b\.pack_ids\)/);
 assert.match(server,/DELETE FROM pack_games WHERE game_id=\?/);
});

test('game pack synchronization snapshots old owners before removing relationships',()=>{
 const server=read('server.js');
 assert.match(server,/previousLinks=.*SELECT pg\.pack_id,p\.price FROM pack_games pg LEFT JOIN packs p/);
 assert.match(server,/for\(const oldLink of previousLinks\)await tx\.run\([\s\S]*pack_content_entitlements/);
});
