import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
test('admin workspace uses the rebuilt index-aligned management design', () => {
  assert.match(html, /class="admin-sidebar"/);
  assert.match(html, /class="admin-main"/);
  assert.match(html, /--blue:#1768e8/);
  assert.match(html, /background:#17191f/);
  assert.match(html, /class="workspace-tabs"/);
});
test('admin workspace retains responsive horizontal mobile navigation styling', () => {
  assert.match(html, /@media\(max-width:760px\)/);
  assert.match(html, /\.workspace-tabs\{display:flex;flex-direction:row;overflow-x:auto/);
});
