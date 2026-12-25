import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const start = server.indexOf("app.get('/api/payments/zarinpal/callback'");
const end = server.indexOf("app.get('/api/", start + 20);
assert.ok(start >= 0 && end > start, 'callback route boundaries exist');
const callback = server.slice(start, end);

test('pack ownership is granted only after gateway verification and inside the guarded transaction', () => {
  const verify = callback.indexOf('await verifyPayment({authority, amount:Number(order.amount)})');
  const transaction = callback.indexOf('await db.transaction(async tx =>');
  const conditionalTransition = callback.indexOf("AND status='pending'", transaction);
  const ownership = callback.indexOf("INSERT INTO pack_ownership", transaction);
  assert.ok(verify >= 0 && transaction > verify && conditionalTransition > transaction && ownership > conditionalTransition);
  assert.match(callback, /if \(changed === 1 && order\.item_type === 'pack' && order\.user_id\)/);
  assert.match(callback, /ON CONFLICT DO NOTHING/);
  assert.match(callback, /grantPackContentEntitlements\(tx,order\.user_id,order\.item_id,order\.id\)/);
});

test('callback cannot grant ownership for cancelled or unverified orders', () => {
  assert.match(callback, /if \(status !== 'OK'\)/);
  assert.match(callback, /status='cancelled'.*status='pending'/s);
  assert.match(callback, /if \(changed === 1 && order\.item_type === 'pack'/);
  assert.match(callback, /ORDER_STATE_CHANGED/);
});
