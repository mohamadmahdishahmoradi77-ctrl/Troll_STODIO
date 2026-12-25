import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../account.html', import.meta.url), 'utf8');
test('account entry defaults to login rather than account center', () => {
  assert.match(html, /id="page-login" class="page auth-page active"|class="page auth-page active"[^>]*id="page-login"/);
  assert.match(html, /Stage 83: deterministic account entry route/);
  assert.match(html, /let target = raw \|\| 'login'/);
});
test('registration deep link remains available', () => {
  assert.match(html, /'login','register','profile','library','support','orders','account'/);
  assert.match(html, /#register opens registration/);
});
