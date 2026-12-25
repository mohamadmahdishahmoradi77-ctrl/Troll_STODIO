import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('Club purchase idempotency keys cannot disclose another user\'s order',()=>{
 const start=server.indexOf("app.post('/api/club/store/:id/purchase'");
 const end=server.indexOf("app.patch('/api/admin/club/orders/:id'",start);
 const route=server.slice(start,end);
 assert.match(route,/SELECT id,user_id,item_id,status,coin_price,item_name_snapshot FROM club_store_orders WHERE idempotency_key=\?/);
 assert.match(route,/String\(prior\.user_id\)===String\(req\.user\.id\)&&String\(prior\.item_id\)===String\(itemId\)/);
 assert.match(route,/IDEMPOTENCY_KEY_CONFLICT/);
});
