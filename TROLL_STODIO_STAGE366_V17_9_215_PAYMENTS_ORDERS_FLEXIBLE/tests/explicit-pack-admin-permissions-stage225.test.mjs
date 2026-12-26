import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('unconfigured admins do not receive content creation, editing, deletion or upload by default',()=>{
 const server=read('server.js');
 assert.match(server,/DEFAULT_ADMIN_PERMISSIONS = new Set\(\['content:read','tickets:read'\]\)/);
 assert.doesNotMatch(server,/DEFAULT_ADMIN_PERMISSIONS = new Set\(\[[^\]]*'content:create'/);
});

test('pack create/edit/delete and private download methods require an explicit owner-configured permission profile',()=>{
 const server=read('server.js');
 assert.match(server,/async function hasExplicitAdminPermission\(userId,permission\)/);
 assert.match(server,/type==='packs'&&req\.user\.role==='admin'.*hasExplicitAdminPermission/);
 assert.match(server,/req\.params\.type==='packs'&&req\.user\.role==='admin'.*hasExplicitAdminPermission/);
 assert.match(server,/app\.get\('\/api\/admin\/games\/:gameId\/downloads'[\s\S]*hasExplicitAdminPermission/);
 assert.match(server,/app\.post\('\/api\/admin\/games\/:gameId\/downloads'[\s\S]*hasExplicitAdminPermission/);
 assert.match(server,/app\.post\('\/api\/admin\/packs\/:id\/games'[\s\S]*hasExplicitAdminPermission/);
});

test('owner permission UI can explicitly grant pack management via content permissions',()=>{
 const owner=read('owner.html'),server=read('server.js');
 assert.match(owner,/content:create/);
 assert.match(owner,/content:edit/);
 assert.match(owner,/content:delete/);
 assert.match(server,/SET_ADMIN_PERMISSIONS/);
});
