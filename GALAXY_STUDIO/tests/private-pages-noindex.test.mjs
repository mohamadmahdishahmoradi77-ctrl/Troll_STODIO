import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const [index, account, admin, owner] = await Promise.all([
  readFile(new URL('../index.html', import.meta.url), 'utf8'),
  readFile(new URL('../account.html', import.meta.url), 'utf8'),
  readFile(new URL('../admin.html', import.meta.url), 'utf8'),
  readFile(new URL('../owner.html', import.meta.url), 'utf8'),
]);

test('account, admin and owner workspaces ask search engines not to index them', () => {
  for (const [name, html] of [['account', account], ['admin', admin], ['owner', owner]]) {
    assert.match(html, /<meta\s+name=["']robots["']\s+content=["']noindex,nofollow["']\s*\/?\s*>/i, `${name} should be noindex`);
  }
});

test('public storefront remains indexable', () => {
  assert.doesNotMatch(index, /<meta\s+name=["']robots["']\s+content=["']noindex/i);
});
