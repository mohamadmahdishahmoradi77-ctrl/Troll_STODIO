import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const html=fs.readFileSync(path.join(root,'owner.html'),'utf8');
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
const account=fs.readFileSync(path.join(root,'account.html'),'utf8');
test('owner console is served as its own route and verifies the server session and owner role',()=>{
 assert.match(server,/app\.get\('\/owner\.html',[^\n]*sendFile\(path\.join\(ROOT,'owner\.html'\)\)/);
 assert.ok(html.includes("api('/auth/me')"));
 assert.ok(html.includes("user.role!=='owner'"));
});
test('owner console uses real owner-only APIs for users, admin permissions, VIP and blue badges',()=>{
 for(const route of ['/admin/users','/admin/access/admins','/admin/access/vip-plans','/admin/access/vip-grants','/admin/access/blue-badge-plans','/admin/access/blue-badge-grants','/admin/access/blue-badge-requests','/admin/audit']) assert.ok(html.includes(route),`missing ${route}`);
 for(const route of ["app.get('/api/admin/users',requireOwner","app.get('/api/admin/access/admins',requireOwner","app.get('/api/admin/access/vip-plans',requireAdmin","app.get('/api/admin/access/blue-badge-plans',requireOwner","app.get('/api/admin/audit',requireOwner"]) assert.ok(server.includes(route),`missing owner guard ${route}`);
});
test('owner-only console does not add public content lists to account.html',()=>{
 assert.doesNotMatch(account,/id="page-(home|games|packs|news|tutorials)"/);
 assert.ok(index.includes('id="page-home"'));
});
test('login entry points route owner and admins to their separate consoles',()=>{
 assert.ok(index.includes("gtUser?.role==='owner'?'owner.html':gtUser?.role==='admin'?'admin.html':'account.html#profile'"));
 assert.ok(account.includes("gtUser?.role==='owner')window.location.assign('owner.html')"));
});
