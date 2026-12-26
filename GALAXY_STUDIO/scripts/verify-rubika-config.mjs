const required = ['RUBIKA_BOT_TOKEN', 'RUBIKA_WEBHOOK_SECRET', 'APP_URL', 'RUBIKA_ADMIN_IDS'];
const missing = required.filter(key => !String(process.env[key] || '').trim());
let failures = 0;
for (const key of required) {
  if (missing.includes(key)) {
    console.error(`[MISSING] ${key}`);
    failures++;
  } else {
    console.log(`[OK] ${key} is set (value hidden)`);
  }
}

const appUrl = String(process.env.APP_URL || '').trim();
if (appUrl) {
  try {
    const parsed = new URL(appUrl);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
      console.error('[INVALID] APP_URL must be a public HTTPS base URL without credentials, query, or fragment.');
      failures++;
    } else {
      console.log('[OK] APP_URL uses HTTPS.');
    }
  } catch {
    console.error('[INVALID] APP_URL is not a valid URL.');
    failures++;
  }
}

const secret = String(process.env.RUBIKA_WEBHOOK_SECRET || '').trim();
if (secret && secret.length < 32) {
  console.error('[WEAK] RUBIKA_WEBHOOK_SECRET should be at least 32 characters; use a cryptographically random value.');
  failures++;
} else if (secret) {
  console.log('[OK] RUBIKA_WEBHOOK_SECRET length is sufficient (value hidden).');
}

const adminIds = String(process.env.RUBIKA_ADMIN_IDS || '').split(',').map(v => v.trim()).filter(Boolean);
if (adminIds.length && new Set(adminIds).size !== adminIds.length) {
  console.error('[INVALID] RUBIKA_ADMIN_IDS contains duplicate IDs.');
  failures++;
} else if (adminIds.length) {
  console.log(`[OK] ${adminIds.length} admin sender ID(s) configured (values hidden).`);
}

if (process.env.NODE_ENV === 'production' && String(process.env.SESSION_SECRET || '').trim().length < 32) {
  console.error('[WEAK] In production, SESSION_SECRET should be at least 32 characters.');
  failures++;
}
if (!String(process.env.ZARINPAL_MERCHANT_ID || '').trim()) {
  console.warn('[WARN] ZARINPAL_MERCHANT_ID is not set; order creation can work, but payment links cannot be initiated.');
}

if (failures) {
  console.error(`Rubika configuration check failed (${failures} issue(s)). Secret values were not printed.`);
  process.exit(1);
}
console.log('Rubika configuration check passed. This checks configuration only; it does not contact Rubika, MySQL, or ZarinPal.');
