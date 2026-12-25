/** Parse the trust-proxy setting without turning the string "false" into an invalid proxy subnet. */
export function parseTrustProxy(value) {
  if (value == null || String(value).trim() === '') return 1;
  const raw = String(value).trim();
  const lower = raw.toLowerCase();
  if (lower === 'true') return true;
  if (lower === 'false') return false;
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
}

/** Fail closed on insecure production secrets and non-HTTPS public URLs. */
export function assertProductionConfig(env = process.env) {
  if (String(env.NODE_ENV || '').trim() !== 'production') return;
  const secret = String(env.SESSION_SECRET || '').trim();
  if (secret.length < 32 || /^(change[_ -]?me|set[_ -]?a[_ -]?long|your[_ -]?|example(?:\.|$)|test(?:[_-]|$)|password123|replace[_ -]?me)/i.test(secret)) {
    throw new Error('SESSION_SECRET must be a real random secret of at least 32 characters in production');
  }
  const ownerUser = String(env.OWNER_USER || env.ADMIN_USER || '').trim();
  const ownerEmail = String(env.OWNER_EMAIL || env.ADMIN_EMAIL || '').trim();
  const ownerPassword = String(env.OWNER_PASSWORD || env.ADMIN_PASSWORD || '').trim();
  if (!/^[a-zA-Z0-9_-]{3,30}$/.test(ownerUser)) throw new Error('OWNER_USER must be 3–30 letters, numbers, underscore or hyphen in production');
  const emailDomain = ownerEmail.split('@').pop().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail) || /(?:^|\.)(?:example|test|invalid|localhost|local)(?:\.|$)/i.test(emailDomain)) throw new Error('OWNER_EMAIL must be a real, non-placeholder email address in production');
  if (ownerPassword.length < 12 || /^(change[_ -]?me|set[_ -]?a[_ -]?long|your[_ -]?|example(?:\.|$)|test(?:[_-]|$)|password123|replace[_ -]?me)/i.test(ownerPassword)) {
    throw new Error('OWNER_PASSWORD must be a unique password of at least 12 characters in production');
  }
  const raw = String(env.APP_URL || '').trim();
  let url;
  try { url = new URL(raw); } catch { throw new Error('APP_URL must be a valid public HTTPS base URL in production'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' || !url.hostname.includes('.') || /(?:^|\.)(?:localhost|local|example|test|invalid)$/i.test(url.hostname)) {
    throw new Error('APP_URL must be a valid public HTTPS base URL in production');
  }
}
