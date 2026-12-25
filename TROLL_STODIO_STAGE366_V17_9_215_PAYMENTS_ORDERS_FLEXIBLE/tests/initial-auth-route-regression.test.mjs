import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('initial valid deep links resolve on first load, including login and register', () => {
  assert.match(html, /const initialRoute = \(window\.location\.hash \|\| ''\)\.replace\(\/\^#\/, ''\)\.split\(\/\[\?&\]\/.*, 1\)\[0\]\.trim\(\);/);
  assert.match(html, /else if \(initialRoute && document\.getElementById\('page-' \+ initialRoute\)\) showPage\(initialRoute\);/);
  assert.match(html, /id="page-login"/);
  assert.match(html, /id="page-register"/);
});
