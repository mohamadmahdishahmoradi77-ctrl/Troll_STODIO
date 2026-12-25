import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club stock state treats explicit null as unlimited (English UI)',()=>{
 assert.match(html,/item\.inventory===null\)return'unlimited'/);
 assert.match(html,/stock==='unlimited'\?'Unlimited stock'/);
});
test('Club stock state fails closed for missing, malformed, or negative inventory',()=>{
 assert.match(html,/item\.inventory===undefined\)return'unknown'/);
 assert.match(html,/!Number\.isSafeInteger\(n\)\|\|n<0\)return'unknown'/);
 assert.match(html,/stock==='unknown'\?'Stock status unavailable'/);
 assert.match(html,/Purchase unavailable/);
});
test('Club purchase action is rendered for positive or unlimited stock',()=>{
 assert.match(html,/stock==='available'\|\|stock==='unlimited'\)\?'<button class="btn" data-buy=/);
 assert.match(html,/return n===0\?'empty':'available'/);
});
