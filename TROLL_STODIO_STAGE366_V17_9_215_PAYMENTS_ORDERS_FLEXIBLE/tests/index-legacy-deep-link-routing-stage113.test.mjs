import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('legacy account deep links are redirected through the shared page switcher', () => {
  assert.match(html, /Stage 113: route legacy deep links through the same standalone-page boundary/);
  assert.match(html, /const priorShowPage = showPage/);
  assert.match(html, /if \(accountRoutes\.has\(name\)\) \{\s*window\.location\.assign\('account\.html#' \+ name\)/);
  assert.match(html, /if \(accountRoutes\.has\(initialRoute\) \|\| initialRoute === 'admin'\) showPage\(initialRoute\)/);
});

test('legacy admin deep links resolve to owner/admin pages or fail closed to account/login', () => {
  assert.match(html, /if \(name === 'admin'\) \{[\s\S]*?if \(!gtToken \|\| !gtUser\)[\s\S]*?index\.html#login[\s\S]*?owner\.html[\s\S]*?admin\.html[\s\S]*?account\.html#profile/);
});
