import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const account=fs.readFileSync(new URL('../account.html',import.meta.url),'utf8');
test('account incentive participation shows progress and accessible progressbar semantics',()=>{
  assert.match(account,/data-gt-incentive-complete/);
  assert.match(account,/role="progressbar"/);
  assert.match(account,/aria-valuenow=/);
  assert.match(account,/criteria matched/);
});
test('account incentive view distinguishes completed participation from reward delivery',()=>{
  assert.match(account,/Awaiting reward delivery/);
  assert.match(account,/Issued/);
  assert.match(account,/pending_delivery/);
});
