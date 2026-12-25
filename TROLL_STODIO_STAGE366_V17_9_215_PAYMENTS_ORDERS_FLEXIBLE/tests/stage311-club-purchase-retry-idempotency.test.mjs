import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club purchase retries reuse a session-persisted idempotency key',()=>{
 assert.match(html,/gt-club-purchase:'\+b\.dataset\.buy/);
 assert.match(html,/sessionStorage\.getItem\(k\)/);
 assert.match(html,/sessionStorage\.setItem\(k,v\)/);
 assert.match(html,/idempotency_key:\(\(\)=>\{/);
 assert.match(html,/sessionStorage\.removeItem\('gt-club-purchase:'\+b\.dataset\.buy\)/);
});
