import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../admin.html',import.meta.url),'utf8');
const server=readFileSync(new URL('../server.js',import.meta.url),'utf8');

test('admin page is independently served by Express',()=>{
 assert.ok(server.includes("app.get('/admin.html',(_req,res)=>res.sendFile(path.join(ROOT,'admin.html')));"));
});
test('admin workspace verifies the live session and role before loading management data',()=>{
 assert.ok(html.includes("user=await api('/auth/me')"));
 assert.ok(html.includes("!['admin','owner'].includes(user.role)"));
 assert.ok(html.includes("api('/admin/access/my-permissions')"));
});
test('content actions use server-side admin endpoints and per-action permissions',()=>{
 for(const route of ['/admin/content/','/admin/tickets','/admin/access/my-permissions'])assert.ok(html.includes(route),`missing API route ${route}`);
 for(const permission of ['content:create','content:edit','content:delete','tickets:reply','tickets:manage'])assert.ok(html.includes("can('"+permission+"')"),`missing permission ${permission}`);
});
test('admin page does not present local preview writes as persisted data',()=>{
 assert.doesNotMatch(html,/saved to preview|local preview|preview item saved/i);
 assert.ok(html.includes("api('/admin/content/'+activeTab"));
});
