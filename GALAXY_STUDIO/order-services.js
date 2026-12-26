import { randomUUID } from 'node:crypto';

/** Shared order/payment operations used by the website API and Rubika bot. */
export async function startZarinpalPayment({ db, user, orderId, requestPayment, getPaymentGatewayUrl, paymentErrorCode, activePaymentLocks }) {
  const paymentLockKey = String(orderId);
  if (activePaymentLocks.has(paymentLockKey)) {
    return { status: 409, body: { error: 'پرداخت این سفارش در حال آماده‌سازی است. لطفاً چند لحظه صبر کنید.' } };
  }
  activePaymentLocks.add(paymentLockKey);
  try {
    const cleanOrderId = String(orderId ?? '').trim().slice(0, 191);
    let order = await db.get("SELECT * FROM orders WHERE id=? AND user_id=? AND item_type IN ('pack','vip') LIMIT 1", [cleanOrderId, user.id]);
    if (!order) return { status: 404, body: { error: 'ORDER_NOT_FOUND' } };
    if (['paid', 'completed'].includes(order.status)) return { status: 409, body: { error: 'ORDER_ALREADY_PAID' } };
    if (order.status === 'cancelled' || order.status === 'rejected') return { status: 409, body: { error: 'ORDER_NOT_PAYABLE' } };
    if (!Number.isSafeInteger(Number(order.amount)) || Number(order.amount) <= 0) return { status: 422, body: { error: 'INVALID_ORDER_AMOUNT' } };
    if (!String(process.env.ZARINPAL_MERCHANT_ID || '').trim()) return { status: 503, body: { error: 'PAYMENT_GATEWAY_NOT_CONFIGURED' } };

    if (order.gateway === 'zarinpal' && order.authority && !String(order.authority).startsWith('__INIT__')) {
      return { status: 200, body: { ok: true, order_id: order.id, authority: order.authority, payment_url: getPaymentGatewayUrl(order.authority) } };
    }
    if (String(order.authority || '').startsWith('__INIT__')) {
      const updated = Date.parse(order.updated_at || '');
      const stale = !Number.isFinite(updated) || (Date.now() - updated) > 5 * 60 * 1000;
      if (!stale) return { status: 409, body: { error: 'پرداخت این سفارش در حال آماده‌سازی است. لطفاً چند لحظه صبر کنید.' } };
      const reset = await db.run("UPDATE orders SET gateway=NULL,authority=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND authority=?", [order.id, user.id, order.authority]);
      const resetRows = Number(reset?.affectedRows ?? reset?.changes ?? reset?.rowCount ?? 0);
      if (resetRows !== 1) return { status: 409, body: { error: 'پرداخت این سفارش در حال آماده‌سازی است. لطفاً چند لحظه صبر کنید.' } };
      order = await db.get("SELECT * FROM orders WHERE id=? AND user_id=? AND item_type IN ('pack','vip') LIMIT 1", [order.id, user.id]);
    }

    const initAuthority = `__INIT__${randomUUID()}`;
    const claim = await db.run("UPDATE orders SET gateway='zarinpal',authority=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND authority IS NULL", [initAuthority, order.id, user.id]);
    const claimRows = Number(claim?.affectedRows ?? claim?.changes ?? claim?.rowCount ?? 0);
    if (claimRows !== 1) {
      const latest = await db.get('SELECT gateway,authority,status FROM orders WHERE id=? AND user_id=?', [order.id, user.id]);
      if (latest?.gateway === 'zarinpal' && latest?.authority && !String(latest.authority).startsWith('__INIT__')) {
        return { status: 200, body: { ok: true, order_id: order.id, authority: latest.authority, payment_url: getPaymentGatewayUrl(latest.authority) } };
      }
      return { status: 409, body: { error: 'پرداخت این سفارش در حال آماده‌سازی است. لطفاً چند لحظه صبر کنید.' } };
    }

    const callbackBase = String(process.env.APP_URL || '').replace(/\/$/, '');
    if (!callbackBase) {
      await db.run("UPDATE orders SET gateway=NULL,authority=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND authority=?", [order.id, user.id, initAuthority]);
      return { status: 500, body: { error: 'APP_URL_NOT_CONFIGURED' } };
    }
    try {
      const payment = await requestPayment({
        amount: Number(order.amount),
        callbackUrl: `${callbackBase}/api/payments/zarinpal/callback`,
        description: order.item_type === 'vip' ? `خرید/تمدید VIP ${order.item_name || 'GALAXY STUDIO'}` : `خرید پک ${order.item_name || 'GALAXY STUDIO'}`,
        metadata: { email: String(user.email || ''), mobile: String(user.mobile || '') }
      });
      const saved = await db.run("UPDATE orders SET gateway='zarinpal',authority=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND authority=?", [payment.authority, order.id, user.id, initAuthority]);
      const savedRows = Number(saved?.affectedRows ?? saved?.changes ?? saved?.rowCount ?? 0);
      if (savedRows !== 1) {
        console.error('ZarinPal authority persistence failed', { orderId: order.id });
        return { status: 502, body: { error: 'PAYMENT_PERSIST_FAILED' } };
      }
      return { status: 200, body: { ok: true, order_id: order.id, authority: payment.authority, payment_url: payment.gatewayUrl } };
    } catch (e) {
      await db.run("UPDATE orders SET gateway=NULL,authority=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='pending' AND authority=?", [order.id, user.id, initAuthority]).catch(() => {});
      console.error('ZarinPal request failed', paymentErrorCode(e), e?.details || e?.message);
      return { status: 502, body: { error: 'PAYMENT_REQUEST_FAILED' } };
    }
  } finally {
    activePaymentLocks.delete(paymentLockKey);
  }
}

