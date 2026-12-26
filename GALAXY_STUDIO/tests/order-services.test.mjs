import assert from 'node:assert/strict';
import { startZarinpalPayment } from '../order-services.js';

process.env.ZARINPAL_MERCHANT_ID = 'test-merchant';
process.env.APP_URL = 'https://example.test';

const pendingOrder = {
  id: 'order-1', user_id: 'user-1', item_type: 'pack', item_name: 'پک تست',
  amount: 199000, status: 'pending', gateway: null, authority: null,
  updated_at: new Date().toISOString(),
};
const sqlCalls = [];
const db = {
  async get(sql, params = []) {
    sqlCalls.push({ type: 'get', sql, params });
    if (sql.includes('SELECT * FROM orders')) return params[1] === 'user-1' ? { ...pendingOrder } : null;
    if (sql.includes('SELECT gateway,authority,status')) return { gateway: 'zarinpal', authority: 'auth-1', status: 'pending' };
    return null;
  },
  async run(sql, params = []) {
    sqlCalls.push({ type: 'run', sql, params });
    return { affectedRows: 1, changes: 1, rowCount: 1 };
  },
};
const activePaymentLocks = new Set();
let paymentCalls = 0;
const result = await startZarinpalPayment({
  db,
  user: { id: 'user-1', email: 'test@example.test' },
  orderId: 'order-1',
  requestPayment: async options => {
    paymentCalls++;
    assert.equal(options.amount, 199000);
    assert.equal(options.callbackUrl, 'https://example.test/api/payments/zarinpal/callback');
    return { authority: 'authority-test', gatewayUrl: 'https://payment.example.test/authority-test' };
  },
  getPaymentGatewayUrl: authority => `https://payment.example.test/${authority}`,
  paymentErrorCode: () => 'TEST_ERROR',
  activePaymentLocks,
});
assert.equal(result.status, 200);
assert.equal(result.body.payment_url, 'https://payment.example.test/authority-test');
assert.equal(paymentCalls, 1);
assert.equal(activePaymentLocks.size, 0, 'payment lock is released after success');
assert.ok(sqlCalls.some(x => x.type === 'run' && x.sql.includes("SET gateway='zarinpal',authority=?")), 'payment authority is claimed and persisted');

const noOrder = await startZarinpalPayment({
  db: { ...db, get: async () => null }, user: { id: 'someone-else' }, orderId: 'order-1',
  requestPayment: async () => { throw new Error('must not call gateway'); },
  getPaymentGatewayUrl: () => '', paymentErrorCode: () => '', activePaymentLocks,
});
assert.equal(noOrder.status, 404, 'users cannot pay another account’s order');

delete process.env.ZARINPAL_MERCHANT_ID;
const noGateway = await startZarinpalPayment({
  db: { ...db, get: async () => ({ ...pendingOrder }) }, user: { id: 'user-1' }, orderId: 'order-1',
  requestPayment: async () => { throw new Error('must not call gateway'); },
  getPaymentGatewayUrl: () => '', paymentErrorCode: () => '', activePaymentLocks: new Set(),
});
assert.equal(noGateway.status, 503, 'payment is not attempted without gateway configuration');
process.env.ZARINPAL_MERCHANT_ID = 'test-merchant';
console.log('Order/payment service tests passed: existing payment flow, ownership check, authority persistence, and lock cleanup.');
