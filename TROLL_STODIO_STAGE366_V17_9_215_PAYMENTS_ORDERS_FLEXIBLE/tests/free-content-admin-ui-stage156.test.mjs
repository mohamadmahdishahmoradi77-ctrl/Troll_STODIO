import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const server=await readFile(new URL('../server.js',import.meta.url),'utf8');
test('free content management tab is exposed to owner and admin role menus',()=>{
 assert.match(html,/data-admin-tab="freeContent">Free content/);
 assert.match(html,/ownerTabs=\[[^\]]*'freeContent'/);
 assert.match(html,/adminTabs=\[[^\]]*'freeContent'/);
});
test('management UI uses live API for list, create, update and delete',()=>{
 for(const needle of ["gtApi('/admin/free-content?page=1&limit=100')","gtApi('/admin/free-content',{method:'POST'","method:'PATCH'","method:'DELETE'","data-gt-fc-edit","data-gt-fc-delete"])assert.ok(html.includes(needle),`missing ${needle}`);
 for(const path of ['/api/admin/free-content','/api/admin/free-content/:id'])assert.ok(server.includes(path));
});
test('management UI validates slug and does not claim local preview saves',()=>{
 assert.match(html,/Slug must use lowercase English letters, numbers and single hyphens/);
 assert.match(html,/Server did not confirm the save/);
 assert.match(html,/await gtApi\('\/admin\/free-content\//);
});

test('download URLs use HTTPS while thumbnails may use internal uploads paths',()=>{
 assert.match(html,/Download URL \(HTTPS only\)/);
 assert.match(html,/id=\"gtFCFile\" type=\"text\" inputmode=\"url\"/);
 assert.match(html,/id=\"gtFCThumb\" type=\"text\" inputmode=\"url\"/);
 assert.match(html,/placeholder=\"https:\/\/… or \/uploads\/image\.webp\"/);
});
