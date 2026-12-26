// Validate cPanel production environment without printing secret values or making network calls.
const failures = [];
const warnings = [];
const value = key => String(process.env[key] || '').trim();
const present = key => value(key).length > 0;
const placeholder = v => /^(?:change[_ -]?me|set[_ -]?a[_ -]?long|your[_ -]?|example(?:\.|$)|test(?:[_-]|$)|password123|replace[_ -]?me)/i.test(String(v || '').trim());
const ok = key => console.log(`[OK] ${key} is set (value hidden)`);
const fail = (key, message) => { console.error(`[FAIL] ${key}: ${message}`); failures.push(key); };

for (const key of ['NODE_ENV', 'APP_URL', 'SESSION_SECRET']) {
  if (!present(key)) fail(key, 'required');
  else ok(key);
}
const ownerUser = value('OWNER_USER') || value('ADMIN_USER');
const ownerEmail = value('OWNER_EMAIL') || value('ADMIN_EMAIL');
const ownerPassword = value('OWNER_PASSWORD') || value('ADMIN_PASSWORD');
const userKey = present('OWNER_USER') ? 'OWNER_USER' : 'ADMIN_USER';
const emailKey = present('OWNER_EMAIL') ? 'OWNER_EMAIL' : 'ADMIN_EMAIL';
const passwordKey = present('OWNER_PASSWORD') ? 'OWNER_PASSWORD' : 'ADMIN_PASSWORD';
if (!ownerUser) fail('OWNER_USER', 'required (legacy ADMIN_USER is accepted as fallback)'); else ok(userKey);
if (!ownerEmail) fail('OWNER_EMAIL', 'required (legacy ADMIN_EMAIL is accepted as fallback)'); else ok(emailKey);
if (!ownerPassword) fail('OWNER_PASSWORD', 'required (legacy ADMIN_PASSWORD is accepted as fallback)'); else ok(passwordKey);
if (present('NODE_ENV') && value('NODE_ENV') !== 'production') fail('NODE_ENV', 'must be production for this release check');
if (present('APP_URL')) {
  try {
    const url = new URL(value('APP_URL'));
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || /(?:^|\.)(?:localhost|local|example|test|invalid)$/i.test(url.hostname) || !url.hostname.includes('.')) {
      fail('APP_URL', 'must be a public HTTPS base URL without credentials, path, query, or fragment');
    } else ok('APP_URL HTTPS');
  } catch { fail('APP_URL', 'must be a valid URL'); }
}
if (present('SESSION_SECRET') && (value('SESSION_SECRET').length < 32 || placeholder(value('SESSION_SECRET')))) fail('SESSION_SECRET', 'must be a real random secret of at least 32 characters, not a placeholder');
if (ownerUser && !/^[a-zA-Z0-9_-]{3,30}$/.test(ownerUser)) fail(userKey, 'must be 3–30 letters, numbers, underscore or hyphen');
if (ownerEmail) {
  const emailDomain = ownerEmail.split('@').pop().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) || /(?:^|\.)(?:example|test|invalid|localhost|local)(?:\.|$)/i.test(emailDomain)) fail(emailKey, 'must be a real, non-placeholder email address');
}
if (ownerPassword && (ownerPassword.length < 12 || placeholder(ownerPassword))) fail(passwordKey, 'use a unique password of at least 12 characters, not a placeholder');

const hasMysqlUrl = present('MYSQL_URL');
const hasMysqlParts = ['MYSQL_HOST', 'MYSQL_DATABASE', 'MYSQL_USER', 'MYSQL_PASSWORD'].every(present);
if (!hasMysqlUrl && !hasMysqlParts) fail('MYSQL configuration', 'set MYSQL_URL or MYSQL_HOST, MYSQL_DATABASE, MYSQL_USER, and MYSQL_PASSWORD');
else {
  if (hasMysqlUrl) {
    try { const u = new URL(value('MYSQL_URL')); if (!['mysql:', 'mysql2:'].includes(u.protocol) || !u.hostname || !u.username || !u.password || !u.pathname.replace(/^\//, '') || placeholder(decodeURIComponent(u.password)) || placeholder(decodeURIComponent(u.pathname.replace(/^\//, '')))) throw new Error(); ok('MYSQL_URL format'); }
    catch { fail('MYSQL_URL', 'must be a valid mysql:// connection URL with host, database, and username'); }
  } else { if (placeholder(value('MYSQL_HOST')) || placeholder(value('MYSQL_DATABASE')) || placeholder(value('MYSQL_USER')) || placeholder(value('MYSQL_PASSWORD'))) fail('MYSQL_* variables', 'replace example/placeholder values with the actual cPanel database settings'); else ok('MYSQL_* variables'); }
}
if (present('MYSQL_PORT') && (!/^\d+$/.test(value('MYSQL_PORT')) || Number(value('MYSQL_PORT')) < 1 || Number(value('MYSQL_PORT')) > 65535)) fail('MYSQL_PORT', 'must be a port from 1 to 65535');
if (present('DB_POOL_SIZE') && (!/^\d+$/.test(value('DB_POOL_SIZE')) || Number(value('DB_POOL_SIZE')) < 1 || Number(value('DB_POOL_SIZE')) > 50)) fail('DB_POOL_SIZE', 'must be an integer from 1 to 50');
if (present('BACKUP_MIN_FREE_BYTES') && (!/^\d+$/.test(value('BACKUP_MIN_FREE_BYTES')) || !Number.isSafeInteger(Number(value('BACKUP_MIN_FREE_BYTES'))))) fail('BACKUP_MIN_FREE_BYTES', 'must be a non-negative safe integer byte count');
if (present('TRUST_PROXY') && !['true','false'].includes(value('TRUST_PROXY').toLowerCase()) && !/^\d+$/.test(value('TRUST_PROXY'))) fail('TRUST_PROXY', 'use true, false, or a non-negative hop count');

const rubikaFields = ['RUBIKA_BOT_TOKEN', 'RUBIKA_WEBHOOK_SECRET'];
if (rubikaFields.some(present) && !rubikaFields.every(present)) fail('Rubika bot', 'set both RUBIKA_BOT_TOKEN and RUBIKA_WEBHOOK_SECRET, or leave both empty');
if (present('RUBIKA_WEBHOOK_SECRET') && value('RUBIKA_WEBHOOK_SECRET').length < 32) fail('RUBIKA_WEBHOOK_SECRET', 'must contain at least 32 characters');
const telegramFields = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET'];
if (telegramFields.some(present) && !telegramFields.every(present)) fail('Telegram bot', 'set both TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET, or leave both empty');
if (present('TELEGRAM_WEBHOOK_SECRET') && !/^[A-Za-z0-9_-]{32,256}$/.test(value('TELEGRAM_WEBHOOK_SECRET'))) fail('TELEGRAM_WEBHOOK_SECRET', 'must be 32–256 characters using letters, numbers, underscore or hyphen');
if (!present('ZARINPAL_MERCHANT_ID')) warnings.push('ZARINPAL_MERCHANT_ID is missing; real payment initiation will not work.');
else if (placeholder(value('ZARINPAL_MERCHANT_ID'))) fail('ZARINPAL_MERCHANT_ID', 'replace the placeholder with the real merchant ID before enabling payments');
if (present('ZARINPAL_CURRENCY') && !['toman', 'rial'].includes(value('ZARINPAL_CURRENCY').toLowerCase())) fail('ZARINPAL_CURRENCY', 'must be toman or rial');
if (present('ZARINPAL_SANDBOX') && !['true', 'false'].includes(value('ZARINPAL_SANDBOX').toLowerCase())) fail('ZARINPAL_SANDBOX', 'must be true or false');

const smtpCore = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS'];
if (smtpCore.some(present) && !smtpCore.every(present)) fail('SMTP configuration', 'set SMTP_HOST, SMTP_USER, and SMTP_PASS together, or leave all three empty');
else if (!smtpCore.some(present)) warnings.push('SMTP is not configured; password-reset emails will not be delivered.');
if (present('SMTP_PORT') && (!/^\d+$/.test(value('SMTP_PORT')) || Number(value('SMTP_PORT')) < 1 || Number(value('SMTP_PORT')) > 65535)) fail('SMTP_PORT', 'must be a port from 1 to 65535');
if (present('SMTP_SECURE') && !['true', 'false'].includes(value('SMTP_SECURE').toLowerCase())) fail('SMTP_SECURE', 'must be true or false');

const vapidKeyRequested = present('VAPID_PUBLIC_KEY') || present('VAPID_PRIVATE_KEY');
if (!vapidKeyRequested) warnings.push('VAPID keys are not configured; browser push notifications are disabled.');
if (vapidKeyRequested && !(present('VAPID_PUBLIC_KEY') && present('VAPID_PRIVATE_KEY') && present('VAPID_SUBJECT'))) fail('VAPID configuration', 'set VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, and VAPID_SUBJECT together, or leave both keys empty');
if (vapidKeyRequested && (placeholder(value('VAPID_PUBLIC_KEY')) || placeholder(value('VAPID_PRIVATE_KEY')))) fail('VAPID keys', 'replace placeholder values with real VAPID keys');
if (vapidKeyRequested && present('VAPID_SUBJECT')) {
  const subject = value('VAPID_SUBJECT');
  const mailto = /^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(subject);
  let httpsSubject = false;
  let subjectDomain = mailto ? subject.replace(/^mailto:/i, '').split('@').pop() : '';
  try { const u = new URL(subject); httpsSubject = u.protocol === 'https:' && !u.username && !u.password; if (httpsSubject) subjectDomain = u.hostname; } catch {}
  if ((!mailto && !httpsSubject) || /(?:^|\.)(?:example|test|invalid|localhost|local)(?:\.|$)/i.test(subjectDomain || '')) fail('VAPID_SUBJECT', 'use a real mailto: contact or HTTPS URL, not a placeholder');
}
for (const warning of warnings) console.warn(`[WARN] ${warning}`);
if (failures.length) {
  console.error(`Production configuration check failed: ${failures.length} issue(s). Secret values were not printed.`);
  process.exit(1);
}
console.log('Production configuration check passed. This validates environment values only; it does not connect to MySQL, cPanel, bot APIs, or ZarinPal.');
