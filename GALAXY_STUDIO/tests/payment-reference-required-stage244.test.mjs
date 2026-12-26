import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');

test('payment callback requires a non-empty gateway reference before changing order status or granting ownership', () => {
  const start = server.indexOf("app.get('/api/payments/zarinpal/callback'");
  const end = server.indexOf("app.get('/api/admin/delivery-requests'", start);
  assert.ok(start >= 0 && end > start);
  const callback = server.slice(start, end);
  const verify = callback.indexOf('await verifyPayment({authority, amount:Number(order.amount)})');
  const refGuard = callback.indexOf("if(!verified?.refId || !String(verified.refId).trim())throw new Error('ZARINPAL_REFERENCE_MISSING')");
  const transaction = callback.indexOf('await db.transaction(async tx =>', verify);
  assert.ok(verify >= 0 && refGuard > verify && transaction > refGuard);
  assert.match(callback, /if \(affectedRows === 1\)[\s\S]*payment success/i);
});

test('missing gateway reference is treated as verification failure, not successful payment', () => {
  const start = server.indexOf("app.get('/api/payments/zarinpal/callback'");
  const end = server.indexOf("app.get('/api/admin/delivery-requests'", start);
  const callback = server.slice(start, end);
  assert.match(callback, /catch \(e\)[\s\S]*return fail\('VERIFY_FAILED'\)/);
  assert.match(callback, /ZARINPAL_REFERENCE_MISSING/);
});
