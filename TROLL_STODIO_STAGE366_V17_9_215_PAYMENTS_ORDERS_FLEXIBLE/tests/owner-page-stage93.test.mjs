import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('owner console exposes prior owner-only order, delivery, moderation, review, backup, analytics and status controls',()=>{
 for(const tab of ['orders','delivery','moderation','reviews','contentAccess','reports','links','backups','analytics','siteStatus']) assert.ok(html.includes('data-tab="'+tab+'"'),`missing owner tab ${tab}`);
 for(const route of ['/admin/orders','/admin/delivery-requests','/admin/moderation/users','/admin/reviews','/admin/access/content/','/admin/owner-reports','/admin/broken-links','/admin/backups','/analytics/summary','/admin/status']) assert.ok(html.includes(route),`missing owner API ${route}`);
});
test('sensitive owner operations require explicit confirmation or current password',()=>{
 assert.ok(html.includes("Confirm that this order has actually been paid?"));
 assert.ok(html.includes("Enter the current owner password to restore this backup:"));
 assert.ok(html.includes("Restoring replaces current database contents."));
 assert.ok(html.includes("if(!confirm('Create a new backup snapshot now?'))return"));
});
test('the owner console uses only server-backed data and does not save owner operations to browser storage',()=>{
 assert.doesNotMatch(html,/(?:localStorage|sessionStorage)\.setItem\(['\"](?:owner-operation|admin-operation|order-action|backup-action|restore-action)['\"]/i);
 assert.ok(html.includes("api('/admin/backups',{method:'POST'"));
 assert.ok(server.includes("app.post('/api/admin/backups',requireOwner"));
});
