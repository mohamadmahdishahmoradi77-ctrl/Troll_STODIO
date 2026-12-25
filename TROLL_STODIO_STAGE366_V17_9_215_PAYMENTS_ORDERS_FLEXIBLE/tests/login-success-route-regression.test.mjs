import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');

test('successful storefront login sends regular users to the authenticated profile route, not clean account entry', () => {
  assert.match(index, /window\.location\.assign\(gtUser\?\.role==='owner'\?'owner\.html':gtUser\?\.role==='admin'\?'admin\.html':'account\.html#profile'\)/);
  assert.doesNotMatch(index, /window\.location\.assign\(gtUser\?\.role==='owner'\?'owner\.html':gtUser\?\.role==='admin'\?'admin\.html':'account\.html'\)/);
});

test('authenticated account entry button also opens profile instead of resetting to login', () => {
  assert.match(index, /window\.location\.assign\(gtUser\.role==='owner'\?'owner\.html':gtUser\.role==='admin'\?'admin\.html':'account\.html#profile'\)/);
});

test('clean account entry still defaults to login for unauthenticated visitors', () => {
  assert.match(account, /let target = raw \|\| 'login'/);
  assert.match(account, /const supported = new Set\(\['login','register','profile','library','support','orders','account'\]\)/);
});
