import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const index = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const account = readFileSync(new URL('../account.html', import.meta.url), 'utf8');

test('public storefront section is remembered for account return navigation', () => {
  assert.match(index, /function syncPageHistory\(name\)\{[\s\S]*?sessionStorage\.setItem\("gt_return_to",name\)/);
  assert.match(index, /name==="login"\|\|name==="register"\)[\s\S]*?sessionStorage\.setItem\("gt_return_to",previous\)/);
});

test('account return links use an allowlisted route and preserve the shared session', () => {
  assert.equal((account.match(/<a[^>]*data-gt-return-site/g) || []).length, 3, 'two auth back links and the main-site footer link should opt into return routing');
  assert.match(account, /\['home','games','packs','news','tutorials'\]\.includes\(candidate\)/);
  assert.match(account, /window\.location\.href='index\.html'\+\(target==='home'\?'':'#'\+target\)/);
  assert.doesNotMatch(account, /data-gt-return-site[^>]*onclick=/);
});
