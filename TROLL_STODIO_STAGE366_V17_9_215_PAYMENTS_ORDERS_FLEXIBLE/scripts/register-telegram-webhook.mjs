const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
const appUrl = String(process.env.APP_URL || '').replace(/\/$/, '');
if (!token || !secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret) || !appUrl.startsWith('https://')) {
  console.error('Set TELEGRAM_BOT_TOKEN, a 32-256 character TELEGRAM_WEBHOOK_SECRET (letters/numbers/_/-), and HTTPS APP_URL.');
  process.exit(1);
}
const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: `${appUrl}/api/telegram/webhook`, secret_token: secret, allowed_updates: ['message', 'edited_message', 'callback_query'], drop_pending_updates: false }),
  signal: AbortSignal.timeout(15000)
});
const data = await response.json().catch(() => ({}));
if (!response.ok || data.ok !== true) {
  console.error(`Telegram webhook registration failed (HTTP ${response.status}).`, JSON.stringify(data));
  process.exit(1);
}
console.log('Telegram webhook registered. Confirm by sending /start to the bot.');
