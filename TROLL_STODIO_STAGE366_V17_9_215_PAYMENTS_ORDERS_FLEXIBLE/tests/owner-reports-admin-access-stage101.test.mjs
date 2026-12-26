import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const admin = await readFile(new URL('../admin.html', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');

test('owner-report read/create/reply endpoints allow only authenticated admins and owners', () => {
  assert.match(server, /async function requireOwnerOrAdmin\(req,res,next\)/);
  for (const route of [
    "app.get('/api/admin/owner-reports',requireOwnerOrAdmin",
    "app.post('/api/admin/owner-reports',requireOwnerOrAdmin",
    "app.get('/api/admin/owner-reports/:id',requireOwnerOrAdmin",
    "app.post('/api/admin/owner-reports/:id/messages',requireOwnerOrAdmin"
  ]) assert.ok(server.includes(route), `missing role guard: ${route}`);
  assert.match(server, /const owner=req\.user\.role==='owner';/);
  assert.match(server, /where=owner\?'1=1':'r\.admin_user_id=\?'/);
});

test('owner-only status changes remain protected and admins cannot read another admin report', () => {
  assert.ok(server.includes("app.patch('/api/admin/owner-reports/:id/status',requireOwner"));
  assert.match(server, /if\(req\.user\.role!=='owner'&&r\.admin_user_id!==req\.user\.id\)return send\(res,403,'FORBIDDEN'\)/);
});

test('dedicated admin workspace includes a working owner-report create/list/reply flow', () => {
  assert.match(admin, /data-admin-tab="ownerReports"[^>]*>Owner reports/);
  assert.match(admin, /activeTab==='ownerReports'\?'\/admin\/owner-reports'/);
  assert.match(admin, /url\+'\?page='\+currentPage\+'&limit=100'/);
  assert.match(admin, /id="ownerReportCreateForm"/);
  assert.match(admin, /id="ownerReportReplyForm"/);
  assert.ok(admin.includes("api('/admin/owner-reports/'+encodeURIComponent(id)+'/messages'"));
});

test('legacy workspace exposes the private report tab to administrators', () => {
  assert.match(index, /const adminTabs=\['games','packs','news','tutorials','freeContent','tickets','ownerReports'\]/);
  assert.match(account, /const adminTabs=\['games','packs','news','tutorials','tickets','ownerReports'\]/);
});
