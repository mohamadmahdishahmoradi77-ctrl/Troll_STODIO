import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
const account=await readFile(new URL('../account.html',import.meta.url),'utf8');
const owner=await readFile(new URL('../owner.html',import.meta.url),'utf8');
test('problem-report buttons and owner incentive automation are wired to server actions',()=>{
 assert.match(index,/reportBrokenItem\('game'\)/);
 assert.match(index,/reportBrokenItem\('pack'\)/);
 assert.match(owner,/b\.id==='runIncentiveAutomation'/);
 assert.match(owner,/\/admin\/access\/incentive-automation\/run/);
});
