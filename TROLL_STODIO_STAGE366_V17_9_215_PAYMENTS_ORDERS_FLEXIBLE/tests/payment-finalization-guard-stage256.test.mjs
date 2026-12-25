import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const callbackStart = server.indexOf("app.get('/api/payments/zarinpal/callback'");
const callbackEnd = server.indexOf("app.post('/api/tickets'", callbackStart);
assert.ok(callbackStart >= 0 && callbackEnd > callbackStart, 'ZarinPal callback route must exist');
const callback = server.slice(callbackStart, callbackEnd);
const adminStart = server.indexOf('async function updateAdminOrderStatus');
const adminEnd = server.indexOf("app.patch('/api/admin/orders/:id'", adminStart);
assert.ok(adminStart >= 0 && adminEnd > adminStart, 'owner order status transition helper must exist');
const adminTransition = server.slice(adminStart, adminEnd);

test('payment callback resolves an order by gateway and exact authority before verification', () => {
  assert.ok(callback.indexOf("WHERE gateway='zarinpal' AND authority=? LIMIT 1") >= 0);
  assert.ok(callback.indexOf("if (status !== 'OK')") >= 0);
  assert.ok(callback.indexOf('await verifyPayment({authority, amount:Number(order.amount)})') > callback.indexOf("if (status !== 'OK')"));
});

test('payment finalization requires a non-empty verified reference and pending-state compare-and-set', () => {
  const verify = callback.indexOf('await verifyPayment({authority, amount:Number(order.amount)})');
  const referenceCheck = callback.indexOf("if(!verified?.refId || !String(verified.refId).trim())");
  const update = callback.indexOf("AND status='pending'", verify);
  assert.ok(verify >= 0 && referenceCheck > verify && update > referenceCheck);
  assert.match(callback, /if \(changed === 1 && order\.item_type === 'pack' && order\.user_id\)/);
});

test('pack ownership and content entitlements are granted in the same transaction only for the winning transition', () => {
  const transaction = callback.indexOf('await db.transaction(async tx =>');
  const ownership = callback.indexOf('INSERT INTO pack_ownership', transaction);
  const entitlements = callback.indexOf('grantPackContentEntitlements(tx,order.user_id,order.item_id,order.id)', transaction);
  assert.ok(transaction >= 0 && ownership > transaction && entitlements > ownership);
  assert.match(callback.slice(transaction, callback.indexOf('return changed;', transaction)), /ON CONFLICT DO NOTHING/);
});

test('repeated callback returns success only after an already-paid order is observed', () => {
  assert.match(callback, /const latest = await db\.get\('SELECT status,authority,ref_id FROM orders WHERE id=\?'\s*,?\[order\.id\]\)/);
  assert.match(callback, /if \(\['paid','completed'\]\.includes\(latest\?\.status\) && latest\?\.authority === authority\)/);
  assert.match(callback, /ORDER_STATE_CHANGED/);
});

test('owner cannot manually mark pack or VIP paid without verified gateway reference', () => {
  assert.ok(adminTransition.includes("if(status==='paid'&&['pack','vip'].includes(order.item_type)&&!(order.gateway==='zarinpal'&&String(order.ref_id||'').trim()))return {error:'PAYMENT_REQUIRES_GATEWAY_VERIFICATION',status:409}"));
  assert.match(adminTransition, /WHERE id=\? AND status=\?/);
});
