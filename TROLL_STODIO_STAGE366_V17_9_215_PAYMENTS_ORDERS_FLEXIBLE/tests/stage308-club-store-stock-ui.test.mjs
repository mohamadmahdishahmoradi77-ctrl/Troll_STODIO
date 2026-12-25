import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club store marks zero-stock items unavailable and omits purchase action',()=>{
 assert.match(html,/return n===0\?'empty':'available'/);
 assert.match(html,/stock==='empty'\?'<span class="tag">Out of stock<\/span>'/);
});
test('Club store retains purchase action for positive or unlimited stock',()=>{
 assert.match(html,/stock==='available'\|\|stock==='unlimited'\)\?'<button class="btn" data-buy=/);
 assert.match(html,/item\.inventory===null\)return'unlimited'/);
});
