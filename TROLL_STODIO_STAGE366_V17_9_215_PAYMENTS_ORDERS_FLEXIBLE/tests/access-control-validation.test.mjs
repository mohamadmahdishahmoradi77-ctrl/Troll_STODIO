import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('VIP plan creation rejects permissions without an enabled action and scope', () => {
  assert.match(server, /async function validateVipPermissions\(value\)/);
  assert.match(server, /if\(!enabled\)continue/);
  assert.match(server, /if\(!entry\.all&&!entry\.items\.length\)return \{error:'VIP_SCOPE_REQUIRED'\}/);
  assert.match(server, /if\(!hasAny\)return \{error:'VIP_PERMISSIONS_REQUIRED'\}/);
  assert.match(server, /const checked=await validateVipPermissions\(req\.body\?\.permissions\)/);
});

test('selected VIP item IDs are checked against the corresponding real content table', () => {
  assert.match(server, /const table=tableFor\(type\),placeholders=entry\.items\.map\(\(\)=>'\?'\)\.join\(','\)/);
  assert.match(server, /SELECT id FROM \$\{table\} WHERE id IN \(\$\{placeholders\}\)/);
  assert.match(server, /VIP_ITEM_NOT_FOUND/);
});

test('VIP grants cannot be issued to inactive users and permissions are revalidated', () => {
  assert.match(server, /SELECT id,role,status FROM users WHERE id=\?'/);
  assert.match(server, /if\(user\.status!=='active'\)return send\(res,409,'USER_NOT_ACTIVE'\)/);
  assert.match(server, /const checked=await validateVipPermissions\(rawPermissions\)/);
});

test('malformed grant start or expiry dates cannot grant permanent access accidentally', () => {
  assert.match(server, /function vipGrantWindowActive\(startsAt,expiresAt,now=Date\.now\(\)\)/);
  assert.match(server, /if\(!Number\.isFinite\(start\)\|\|start>now\)return false/);
  assert.match(server, /return Number\.isFinite\(end\)&&end>now/);
  assert.match(server, /async function activeBlueBadge\(userId\).*vipGrantWindowActive/s);
});


test('VIP content is explicitly classified and protected in public content/search APIs', () => {
  assert.match(server, /async function canAccessContent\(req,type,row,action='view'\)/);
  assert.match(server, /async function filterContentRowsForViewer\(req,type,rows,action='view'\)/);
  assert.match(server, /visibleContentPage\(req,type,\"status='published'\",\[\],order,page,limit\)/);
  assert.match(server, /visibleContentPage\(req,'games',base,params,sort,page,limit\)/);
  assert.match(server, /SET_CONTENT_ACCESS/);
  assert.match(server, /app\.patch\('\/api\/admin\/access\/content\/:type\/:id',requireOwner/);
});
