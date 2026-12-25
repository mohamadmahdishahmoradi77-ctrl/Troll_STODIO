import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('legacy admin deep link requires both token and resolved user before routing', () => {
  assert.match(index, /if \(name === 'admin'\) \{\s*\/\/ Require both a session token and the resolved user[\s\S]*?if \(!gtToken \|\| !gtUser\) \{\s*window\.location\.assign\('index\.html#login'\);/);
  assert.doesNotMatch(index, /role\s*===\s*'admin'\s*\|\|\s*!gtUser/);
});

test('admin workspace routing is limited to resolved owner/admin roles', () => {
  const start = index.indexOf("if (name === 'admin') {");
  const end = index.indexOf("return priorShowPage(name);", start);
  assert.ok(start >= 0 && end > start, 'legacy route guard block must exist');
  const block = index.slice(start, end);
  assert.match(block, /gtUser\.role[\s\S]*?=== 'owner'[\s\S]*?owner\.html/);
  assert.match(block, /gtUser\.role[\s\S]*?=== 'admin'[\s\S]*?admin\.html/);
  assert.match(block, /Administrator access is required/);
});

test('dedicated login and registration forms remain connected to their API routes', () => {
  assert.match(index, /\$\('#dedicatedLoginForm'\)\.addEventListener\('submit'/);
  assert.match(index, /gtApi\('\/auth\/login'/);
  assert.match(index, /\$\('#dedicatedRegisterForm'\)\.addEventListener\('submit'/);
  assert.match(index, /gtApi\('\/auth\/register'/);
  assert.match(index, /\$\('#loginRecoveryLink'\)\.onclick=recoveryModal/);
});
