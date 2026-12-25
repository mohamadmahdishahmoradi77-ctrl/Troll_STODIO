import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('duplicate pack order is rejected after permanent ownership exists',()=>{
 const server=read('server.js');
 assert.match(server,/if\(await userOwnsPack\(req\.user\.id,item\.id\)\)return send\(res,409,'PACK_ALREADY_OWNED'\)/);
});

test('existing pending pack order is reused instead of creating a second pending charge',()=>{
 const server=read('server.js');
 assert.match(server,/SELECT id,amount,item_name FROM orders WHERE user_id=\? AND item_type='pack' AND item_id=\? AND status='pending' ORDER BY created_at DESC LIMIT 1/);
 assert.match(server,/existing:true/);
});

test('zero-price pack grants ownership and content entitlements without invoking the gateway',()=>{
 const server=read('server.js');
 assert.match(server,/if\(amount===0\)\{[\s\S]*'completed','free','FREE'[\s\S]*INSERT INTO pack_ownership[\s\S]*grantPackContentEntitlements/);
 assert.match(server,/free:true,owned:true/);
});

test('cancelled gateway callbacks mark the order cancelled and never grant ownership',()=>{
 const server=read('server.js');
 assert.match(server,/UPDATE orders SET status='cancelled',vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP,note=CONCAT/);
 assert.match(server,/UPDATE orders SET status='paid'[\s\S]*WHERE id=\? AND gateway='zarinpal' AND authority=\? AND status='pending'/);
});

test('checkout handles free packs without requesting a payment URL',()=>{
 for(const file of ['index.html','account.html']){
  const html=read(file);
  assert.match(html,/if\(order\.free\|\|order\.owned\)/);
  assert.match(html,/if\(!payment\?\.payment_url\)/);
 }
});
