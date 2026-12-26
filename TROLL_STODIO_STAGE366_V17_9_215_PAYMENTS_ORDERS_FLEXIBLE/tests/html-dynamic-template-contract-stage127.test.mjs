import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = fs.readFileSync(path.join(root,'index.html'),'utf8');
const account = fs.readFileSync(path.join(root,'account.html'),'utf8');
const admin = fs.readFileSync(path.join(root,'admin.html'),'utf8');
const owner = fs.readFileSync(path.join(root,'owner.html'),'utf8');

test('admin editor creates keyed field IDs with matching labels', () => {
  assert.match(admin, /id="field-'\+key\+'"/);
  assert.match(admin, /for="field-'\+key\+'"/);
  assert.match(admin, /cfg\.fields\.map\(\(\[key,label,type,required\]\)=>/);
});

test('owner user management IDs are keyed by user ID and queried with the same key', () => {
  assert.match(index, /id="gt-role-'\+escText\(u\.id\)/);
  assert.match(index, /id="gt-status-'\+escText\(u\.id\)/);
  assert.match(index, /\$\('#gt-role-'\+CSS\.escape\(id\)\)/);
  assert.match(index, /\$\('#gt-status-'\+CSS\.escape\(id\)\)/);
});

test('admin ticket and owner permission controls use stable record keys', () => {
  assert.match(index, /id="gtAdminReply-'\+id\+'"/);
  assert.match(index, /\$\('#gtAdminReply-'\+CSS\.escape\(id\)\)/);
  assert.match(owner, /data-permission-user="'\+esc\(u\.id\)/);
  assert.match(owner, /data-save-permissions="'\+esc\(u\.id\)/);
});

test('index and account dynamic content editor submits to the API-backed handler', () => {
  for (const source of [index,account]) {
    assert.match(source, /contentForm\s*=\s*function\s*\(/);
    assert.match(source, /gtApi\("\/admin\/content\/"\+type/);
    assert.match(source, /if\(!gtUser\)gtUser=await gtApi\("\/auth\/me"\)/);
  }
});
