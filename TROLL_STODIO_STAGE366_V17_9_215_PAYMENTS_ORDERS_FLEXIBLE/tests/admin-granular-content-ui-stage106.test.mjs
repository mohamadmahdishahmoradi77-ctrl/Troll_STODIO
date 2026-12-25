import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('embedded admin UI defers edit/delete visibility to granular permission checks', () => {
  const roleWrapperStart = html.indexOf('// FINAL OWNER/ADMIN PERMISSIONS');
  const permissionWrapperStart = html.indexOf('// Fine-grained admin permissions are reflected');
  assert.ok(roleWrapperStart >= 0 && permissionWrapperStart > roleWrapperStart);
  const roleWrapper = html.slice(roleWrapperStart, permissionWrapperStart);
  assert.doesNotMatch(roleWrapper, /querySelectorAll\('\[data-edit,\[data-delete\]'\)\.forEach\(el=>el\.remove\(\)\)/);
  assert.doesNotMatch(roleWrapper, /last\.textContent='Read only'/);
  assert.match(html, /if\(!permissions\.has\('content:edit'\)\)document\.querySelectorAll\('#adminContent \[data-edit\]'\)\.forEach\(el=>el\.remove\(\)\)/);
  assert.match(html, /if\(!permissions\.has\('content:delete'\)\)document\.querySelectorAll\('#adminContent \[data-delete\]'\)\.forEach\(el=>el\.remove\(\)\)/);
});

test('granular permission lookup fails closed by removing edit, delete, and create controls', () => {
  assert.match(html, /catch\(error\)\{[\s\S]*?querySelectorAll\('#adminContent \[data-edit\],#adminContent \[data-delete\],#adminContent #addContent'\)\.forEach\(el=>el\.remove\(\)\)/);
});
