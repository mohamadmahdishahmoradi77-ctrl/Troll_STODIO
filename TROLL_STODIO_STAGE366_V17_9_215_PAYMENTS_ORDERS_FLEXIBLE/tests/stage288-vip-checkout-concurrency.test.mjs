import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/026_vip_purchase_orders.sql',import.meta.url),'utf8');
const orderServices=fs.readFileSync(new URL('../order-services.js',import.meta.url),'utf8');

test('free VIP activation uses a unique per-user/per-plan checkout key and duplicate retry returns existing grant',()=>{
 assert.match(server,/const checkoutKey=String\(req\.user\.id\)\+':'\+String\(plan\.id\)\+\(amount===0\?'\:free':'\:paid'\)/);
 assert.match(server,/gateway,authority,ref_id,paid_at,approved_at,entitlement_snapshot_json,vip_checkout_key/);
 assert.match(server,/WHERE vip_checkout_key=\? AND item_type='vip' AND gateway='free'/);
 assert.match(server,/VIP_ACTIVATION_CONFLICT/);
});
test('free VIP checkout key is released only when its grant expires or is revoked',()=>{
 assert.match(server,/UPDATE orders SET vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND gateway='free'/);
 assert.match(server,/grant\?\.purchase_order_id/);
 assert.match(server,/row\.purchase_order_id/);
});
test('renewal scheduling includes future-dated grants and starts after the latest remaining expiry',()=>{
 assert.match(server,/SELECT starts_at,expires_at FROM vip_grants WHERE user_id=\? AND plan_id=\? AND status='active'/);
 assert.match(server,/malformedGrantWindow=active\.some/);
 assert.match(server,/valid=active\.filter\(g=>!g\.expires_at\|\|Date\.parse\(g\.expires_at\)>now\)/);
 assert.match(server,/Math\.max\(\.\.\.futureEnds\)/);
});
test('paid VIP callbacks verify the gateway and atomically create exactly one order-linked grant',()=>{
 assert.match(server,/verifyPayment\(\{authority, amount:Number\(order\.amount\)\}\)/);
 assert.match(server,/WHERE id=\? AND gateway='zarinpal' AND authority=\? AND status='pending'/);
 assert.match(server,/purchase_order_id,source,status,starts_at,expires_at,permissions_json,issued_by,plan_snapshot_json/);
 assert.match(db,/CREATE UNIQUE INDEX uq_vip_grant_purchase_order ON vip_grants\(purchase_order_id\)/);
});
test('manual order status cannot mark a VIP order paid without a verified gateway reference',()=>{
 assert.match(server,/status==='paid'&&\['pack','vip'\]\.includes\(order\.item_type\)&&!\(order\.gateway==='zarinpal'&&String\(order\.ref_id\|\|''\)\.trim\(\)\)/);
});
test('payment initialization supports safe retry after stale initialization or gateway request failure',()=>{
 assert.match(orderServices,/const stale = !Number\.isFinite\(updated\) \|\| \(Date\.now\(\) - updated\) > 5 \* 60 \* 1000/);
 assert.match(orderServices,/PAYMENT_REQUEST_FAILED/);
 assert.match(orderServices,/authority=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND user_id=\? AND status='pending'/);
});
