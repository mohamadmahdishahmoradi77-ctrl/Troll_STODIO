const token = String(process.env.RUBIKA_BOT_TOKEN || '').trim();
const secret = String(process.env.RUBIKA_WEBHOOK_SECRET || '').trim();
const appUrl = String(process.env.APP_URL || '').replace(/\/$/, '');
if (!token || !secret || !appUrl.startsWith('https://')) {
  console.error('Set RUBIKA_BOT_TOKEN, RUBIKA_WEBHOOK_SECRET and HTTPS APP_URL in the server environment first.');
  process.exit(1);
}
const url = `${appUrl}/api/rubika/webhook/${encodeURIComponent(secret)}`;
for (const type of ['ReceiveUpdate', 'ReceiveInlineMessage']) {
  const response = await fetch(`https://botapi.rubika.ir/v3/${encodeURIComponent(token)}/updateBotEndpoints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, type }),
    signal: AbortSignal.timeout(15000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.status === 'ERROR' || data.ok === false) {
    console.error(`Webhook registration failed for ${type} (HTTP ${response.status}).`, JSON.stringify(data));
    process.exit(1);
  }
  console.log(`Webhook registered for ${type}.`);
}
console.log('Webhook registration request completed. Confirm delivery by sending /start to the bot.');
