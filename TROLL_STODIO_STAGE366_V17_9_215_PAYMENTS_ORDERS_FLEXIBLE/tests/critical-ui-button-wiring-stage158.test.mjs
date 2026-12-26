import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';
const index=await readFile(new URL('../index.html',import.meta.url),'utf8');
const account=await readFile(new URL('../account.html',import.meta.url),'utf8');
const owner=await readFile(new URL('../owner.html',import.meta.url),'utf8');
test('free-content search, pagination and return buttons have explicit listeners',()=>{
 for(const id of ['freeContentSearchBtn','freeContentLoadMore','freeContentBack'])assert.ok(index.includes("#"+id+"')?.addEventListener")||index.includes("#"+id+"')?.onclick"),`missing listener for ${id}`);
});
test('account retry, notification and push buttons are delegated to live API handlers',()=>{
 for(const id of ['gtAccountRetry','gtReadAllNotifications','gtEnablePush','gtDisablePush'])assert.ok(index.includes("e.target.id==="+"'"+id+"'")||index.includes("e.target.id==='"+id+"'"),`missing delegated handler for ${id}`);
 assert.ok(index.includes("e.target.closest('[data-gt-read-notification]')"));
});
test('problem-report buttons and owner incentive automation are wired to server actions',()=>{
 assert.match(index,/reportBrokenItem\('game'\)/);
 assert.match(index,/reportBrokenItem\('pack'\)/);
 assert.match(owner,/b\.id==='runIncentiveAutomation'/);
 assert.match(owner,/\/admin\/access\/incentive-automation\/run/);
});
test('account deletion requires authenticated confirmation and calls the server',()=>{
 for(const html of [index,account]){
  assert.match(html,/deleteAccount\.onclick=async\(\)=>/);
  assert.match(html,/gtApi\('\/auth\/account',\{method:'DELETE',body:JSON\.stringify\(\{password\}\)\}\)/);
 }
});
