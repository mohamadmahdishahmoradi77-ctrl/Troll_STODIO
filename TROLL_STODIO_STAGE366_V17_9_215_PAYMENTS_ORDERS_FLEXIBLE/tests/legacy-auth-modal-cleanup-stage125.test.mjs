import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const page of ['index.html','account.html']) {
  const source = fs.readFileSync(path.join(root,page),'utf8');
  test(page+' routes auth through dedicated pages rather than superseded modal forms', () => {
    assert.doesNotMatch(source, /id="loginForm"|id="registerForm"/);
    assert.doesNotMatch(source, /Password recovery needs the server email service to be configured\.|Password recovery requires a configured email service and backend\./);
    assert.match(source, /signInModal\s*=\s*function\(\)\s*\{\s*showPage\('login'\);?\s*\}/);
    assert.match(source, /registerModal\s*=\s*function\(\)\s*\{\s*showPage\('register'\);?\s*\}/);
    assert.match(source, /\$\('#dedicatedLoginForm'\)\.addEventListener\('submit'/);
    assert.match(source, /\$\('#dedicatedRegisterForm'\)\.addEventListener\('submit'/);
    assert.match(source, /gtApi\('\/auth\/forgot'/);
  });
}
