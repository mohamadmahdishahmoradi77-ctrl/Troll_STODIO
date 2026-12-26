import crypto from 'node:crypto';

const LIVE_API = 'https://api.zarinpal.com/pg/v4/payment';
const LIVE_GATEWAY = 'https://www.zarinpal.com/pg/StartPay/';
const SANDBOX_GATEWAY = 'https://sandbox.zarinpal.com/pg/StartPay/';
const SANDBOX_API = 'https://sandbox.zarinpal.com/pg/v4/payment';

// ZarinPal's current REST API v4 uses JSON request/verify calls.
// The project keeps the merchant ID server-side and never exposes it to the browser.
function config() {
  const merchantId = String(process.env.ZARINPAL_MERCHANT_ID || '').trim();
  const sandbox = String(process.env.ZARINPAL_SANDBOX || 'false').toLowerCase() === 'true';
  const currency = String(process.env.ZARINPAL_CURRENCY || 'toman').toLowerCase();
  if (!merchantId) throw new Error('ZARINPAL_MERCHANT_ID is not configured');
  if (!['toman', 'rial'].includes(currency)) throw new Error('ZARINPAL_CURRENCY must be toman or rial');
  // Keep the live v4 endpoint as the default. If ZarinPal changes sandbox routing,
  // the sandbox switch can be adjusted centrally without touching order logic.
  const apiBase = sandbox ? SANDBOX_API : LIVE_API;
  const gatewayBase = sandbox ? SANDBOX_GATEWAY : LIVE_GATEWAY;
  return { merchantId, currency, apiBase, gatewayBase, sandbox };
}

function amountToRial(amount) {
  const n = Number(amount);
  if (!Number.isSafeInteger(n) || n <= 0) throw new Error('INVALID_PAYMENT_AMOUNT');
  const rial = config().currency === 'toman' ? n * 10 : n;
  if (!Number.isSafeInteger(rial) || rial < 1000) throw new Error('INVALID_PAYMENT_AMOUNT');
  return rial;
}

async function postJson(url, body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error('ZARINPAL_HTTP_ERROR');
      err.details = { status: response.status, data };
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestPayment({ amount, callbackUrl, description, metadata = {} }) {
  const c = config();
  const payload = {
    merchant_id: c.merchantId,
    amount: amountToRial(amount),
    callback_url: callbackUrl,
    description: String(description || 'خرید پک GALAXY STUDIO').slice(0, 255),
    metadata
  };
  const result = await postJson(`${c.apiBase}/request.json`, payload);
  const code = Number(result?.data?.code);
  if (code !== 100 || !result?.data?.authority) {
    const err = new Error('ZARINPAL_REQUEST_FAILED');
    err.details = result;
    throw err;
  }
  return {
    authority: String(result.data.authority),
    fee: result.data.fee ?? null,
    feeType: result.data.fee_type ?? null,
    gatewayUrl: `${c.gatewayBase}${encodeURIComponent(String(result.data.authority))}`
  };
}

export function getPaymentGatewayUrl(authority) {
  const c = config();
  const value = String(authority || '').trim();
  if (!value) throw new Error('INVALID_PAYMENT_AUTHORITY');
  return `${c.gatewayBase}${encodeURIComponent(value)}`;
}

export async function verifyPayment({ authority, amount }) {
  const c = config();
  const result = await postJson(`${c.apiBase}/verify.json`, {
    merchant_id: c.merchantId,
    amount: amountToRial(amount),
    authority: String(authority)
  });
  const code = Number(result?.data?.code);
  if (![100, 101].includes(code)) {
    const err = new Error('ZARINPAL_VERIFY_FAILED');
    err.details = result;
    throw err;
  }
  return {
    code,
    refId: result?.data?.ref_id != null ? String(result.data.ref_id) : null,
    cardPan: result?.data?.card_pan ? String(result.data.card_pan) : null,
    fee: result?.data?.fee ?? null,
    feeType: result?.data?.fee_type ?? null,
    raw: result
  };
}

export function paymentErrorCode(error) {
  const code = error?.details?.errors?.code ?? error?.details?.data?.code ?? null;
  return code == null ? null : String(code);
}

export function safePaymentReference() {
  return crypto.randomBytes(8).toString('hex');
}
