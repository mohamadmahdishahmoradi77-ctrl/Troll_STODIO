import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const account = fs.readFileSync(path.join(root, 'account.html'), 'utf8');

test('page switcher restores account chrome and mobile navigation outside authentication pages', () => {
  assert.match(account, /function showPage\(name\)\{.*?document\.body\.classList\.toggle\("auth-route-active",name==="login"\|\|name==="register"\)/s);
  assert.match(account, /body\.auth-route-active header, body\.auth-route-active \.footer, body\.auth-route-active \.mobile-bottom \{ display:none !important; \}/);
});

test('successful login and registration return through the shared page switcher', () => {
  assert.match(account, /toast\('Signed in successfully'\);if\(gtUser\?\.role==='owner'\)window\.location\.assign\('owner\.html'\);else if\(gtUser\?\.role==='admin'\)window\.location\.assign\('admin\.html'\);else showPage\('profile'\)/);
  assert.match(account, /toast\('Account created\. Please sign in\.'\);\$\('#dedicatedLoginIdentity'\)\.value=.*?showPage\('login'\)/);
});
