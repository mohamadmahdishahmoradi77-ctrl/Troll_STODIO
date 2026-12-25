import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('allowed embedded admin tab clicks select the tab, update active styling, and render it', () => {
  assert.match(html, /document\.getElementById\('adminTabs'\)\?\.addEventListener\('click',function\(e\)\{[\s\S]*?const tab=e\.target\.closest\('\[data-admin-tab\]'\);[\s\S]*?if\(!tab\|\|tab\.hidden\)return;[\s\S]*?adminTab=tab\.dataset\.adminTab;[\s\S]*?document\.querySelectorAll\('#adminTabs \[data-admin-tab\]'\)\.forEach\(el=>el\.classList\.toggle\('active',el===tab\)\);[\s\S]*?renderAdmin\(\)/);
});

test('admin tab navigation checks role-allowed tabs before rendering', () => {
  assert.match(html, /const allowed=role==='owner'\?ownerTabs:adminTabs;[\s\S]*?if\(!allowed\.includes\(tab\.dataset\.adminTab\)\)return;[\s\S]*?adminTab=tab\.dataset\.adminTab/);
});
