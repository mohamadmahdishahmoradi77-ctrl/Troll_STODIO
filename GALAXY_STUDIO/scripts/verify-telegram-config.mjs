const required = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'APP_URL'];
let failures = 0;
for (const key of required) {
  if (!String(process.env[key] || '').trim()) { console.error(`[MISSING] ${key}`); failures++; }
  else console.log(`[OK] ${key} is set (value hidden)`);
}
const appUrl = String(process.env.APP_URL || '').trim();
if (appUrl) {
  try {
    const url = new URL(appUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) { console.error('[INVALID] APP_URL must be a public HTTPS base URL without credentials, query or fragment.'); failures++; }
  } catch { console.error('[INVALID] APP_URL is not a valid URL.'); failures++; }
}
const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
if (secret && !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) { console.error('[INVALID] TELEGRAM_WEBHOOK_SECRET must be 32–256 characters using letters, numbers, underscore or hyphen.'); failures++; }
const ids = String(process.env.TELEGRAM_ADMIN_IDS || '').split(',').map(x=>x.trim()).filter(Boolean);
if (ids.some(id=>!/^\d+$/.test(id))) { console.error('[INVALID] TELEGRAM_ADMIN_IDS must contain numeric Telegram user IDs separated by commas.'); failures++; }
if (process.env.NODE_ENV === 'production' && String(process.env.SESSION_SECRET || '').trim().length < 32) { console.error('[WEAK] SESSION_SECRET should be at least 32 characters in production.'); failures++; }
if (failures) { console.error(`Telegram configuration check failed (${failures} issue(s)). Secret values were not printed.`); process.exit(1); }
console.log('Telegram configuration check passed. This checks local settings only; it does not contact Telegram, MySQL or ZarinPal.');
