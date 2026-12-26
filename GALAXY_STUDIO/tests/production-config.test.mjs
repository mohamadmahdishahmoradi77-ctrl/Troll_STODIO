import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts', 'verify-production-config.mjs');
const base = {
  NODE_ENV: 'production', APP_URL: 'https://gametroll.com', SESSION_SECRET: 's'.repeat(40),
  ADMIN_USER: 'site_admin', ADMIN_EMAIL: 'admin@gametroll.com', ADMIN_PASSWORD: 'p'.repeat(16),
  MYSQL_HOST: 'localhost', MYSQL_PORT: '3306', MYSQL_DATABASE: 'gt_database', MYSQL_USER: 'gt_user', MYSQL_PASSWORD: 'db-secret-123456',
  TRUST_PROXY: '1', DB_POOL_SIZE: '5',
};
function run(overrides = {}) {
  return spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', env: { ...process.env, ...base, ...overrides } });
}
const good = run({});
assert.equal(good.status, 0, `valid config should pass: ${good.stderr}`);
assert.match(good.stdout, /Production configuration check passed/);
assert.doesNotMatch(good.stdout + good.stderr, /db-secret-123456|pppppp/);
assert.match(good.stderr, /SMTP is not configured/);
assert.match(good.stderr, /VAPID keys are not configured/);
const ownerOnly = run({ OWNER_USER: 'site_owner', OWNER_EMAIL: 'owner@gametroll.com', OWNER_PASSWORD: 'owner-strong-password-123', ADMIN_USER: '', ADMIN_EMAIL: '', ADMIN_PASSWORD: '' });
assert.equal(ownerOnly.status, 0, `OWNER_* settings should pass without legacy ADMIN_* settings: ${ownerOnly.stderr}`);
const mysqlUrl = run({ MYSQL_URL: 'mysql://gt_user:db-secret-123456@localhost:3306/gt_database', MYSQL_HOST: '', MYSQL_DATABASE: '', MYSQL_USER: '', MYSQL_PASSWORD: '' });
assert.equal(mysqlUrl.status, 0, `valid localhost MYSQL_URL should pass: ${mysqlUrl.stderr}`);
const placeholderMysqlUrl = run({ MYSQL_URL: 'mysql://gt_user:CHANGE_ME@localhost:3306/gt_database', MYSQL_HOST: '', MYSQL_DATABASE: '', MYSQL_USER: '', MYSQL_PASSWORD: '' });
assert.equal(placeholderMysqlUrl.status, 1, 'placeholder MYSQL_URL password should fail');
const missingDb = run({ MYSQL_HOST: '', MYSQL_DATABASE: '', MYSQL_USER: '', MYSQL_PASSWORD: '' });
assert.equal(missingDb.status, 1, 'missing database settings should fail');
assert.match(missingDb.stderr, /MYSQL configuration/);
const insecureUrl = run({ APP_URL: 'http://gametroll.com' });
assert.equal(insecureUrl.status, 1, 'HTTP production URL should fail');
assert.match(insecureUrl.stderr, /APP_URL/);
const placeholderPassword = run({ ADMIN_PASSWORD: 'CHANGE_ME_TO_A_STRONG_PASSWORD', OWNER_PASSWORD: '' });
assert.equal(placeholderPassword.status, 1, 'example admin password must fail');
assert.match(placeholderPassword.stderr, /ADMIN_PASSWORD/);
const placeholderDomain = run({ APP_URL: 'https://your-domain.example' });
assert.equal(placeholderDomain.status, 1, 'example domain must fail');
assert.match(placeholderDomain.stderr, /APP_URL/);
const placeholderOwnerEmail = run({ ADMIN_EMAIL: 'admin@example.test' });
assert.equal(placeholderOwnerEmail.status, 1, 'placeholder owner email domain must fail');
assert.match(placeholderOwnerEmail.stderr, /ADMIN_EMAIL/);
const weakSecret = run({ SESSION_SECRET: 'short' });
assert.equal(weakSecret.status, 1, 'short session secret should fail');
assert.match(weakSecret.stderr, /SESSION_SECRET/);
const halfBot = run({ RUBIKA_BOT_TOKEN: 'fake-token', RUBIKA_WEBHOOK_SECRET: '' });
assert.equal(halfBot.status, 1, 'partial bot config should fail');
assert.match(halfBot.stderr, /Rubika bot/);
const halfSmtp = run({ SMTP_HOST: 'smtp.gametroll.com', SMTP_USER: 'mailer@gametroll.com', SMTP_PASS: '' });
assert.equal(halfSmtp.status, 1, 'partial SMTP configuration should fail instead of silently disabling mail');
assert.match(halfSmtp.stderr, /SMTP configuration/);
const badBackupReserve = run({ BACKUP_MIN_FREE_BYTES: '-1' });
assert.equal(badBackupReserve.status, 1, 'negative backup reserve must fail');
assert.match(badBackupReserve.stderr, /BACKUP_MIN_FREE_BYTES/);
const validBackupReserve = run({ BACKUP_MIN_FREE_BYTES: '134217728' });
assert.equal(validBackupReserve.status, 0, 'valid backup reserve must pass');
const badSmtpPort = run({ SMTP_PORT: '70000' });
assert.equal(badSmtpPort.status, 1, 'invalid SMTP port should fail');
assert.match(badSmtpPort.stderr, /SMTP_PORT/);
const halfVapid = run({ VAPID_PUBLIC_KEY: 'public-test-key', VAPID_PRIVATE_KEY: '', VAPID_SUBJECT: 'mailto:admin@gametroll.com' });
assert.equal(halfVapid.status, 1, 'partial VAPID config should fail');
assert.match(halfVapid.stderr, /VAPID configuration/);
const placeholderVapidSubject = run({ VAPID_PUBLIC_KEY: 'public-test-key', VAPID_PRIVATE_KEY: 'private-test-key', VAPID_SUBJECT: 'mailto:admin@example.com' });
assert.equal(placeholderVapidSubject.status, 1, 'placeholder VAPID subject should fail');
assert.match(placeholderVapidSubject.stderr, /VAPID_SUBJECT/);
const placeholderVapidUrl = run({ VAPID_PUBLIC_KEY: 'public-test-key', VAPID_PRIVATE_KEY: 'private-test-key', VAPID_SUBJECT: 'https://example.com/contact' });
assert.equal(placeholderVapidUrl.status, 1, 'placeholder HTTPS VAPID subject should fail');
assert.match(placeholderVapidUrl.stderr, /VAPID_SUBJECT/);
const badCurrency = run({ ZARINPAL_CURRENCY: 'dollars' });
assert.equal(badCurrency.status, 1, 'unsupported payment currency should fail');
assert.match(badCurrency.stderr, /ZARINPAL_CURRENCY/);
const badSandbox = run({ ZARINPAL_SANDBOX: 'maybe' });
assert.equal(badSandbox.status, 1, 'invalid sandbox switch should fail');
assert.match(badSandbox.stderr, /ZARINPAL_SANDBOX/);
console.log('Production configuration tests passed: core secrets/URLs/MySQL, placeholder owner email, bot pairing, SMTP pairing/port, VAPID pairing/subject, ZarinPal currency/sandbox, and secret redaction.');
