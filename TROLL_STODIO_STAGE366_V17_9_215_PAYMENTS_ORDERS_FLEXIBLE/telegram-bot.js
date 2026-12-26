import crypto from 'node:crypto';

const API_BASE = 'https://api.telegram.org';
const clean = (value, max = 3500) => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
const sha256 = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const equalSecret = (a, b) => {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
};
const affected = result => Number(result?.affectedRows ?? result?.changes ?? result?.rowCount ?? 0);

export async function setupTelegramBot(app, { db, requireAuth, startPaymentForUser } = {}) {
  if (!app || !db) throw new Error('Telegram bot requires app and db');
  await db.run(`CREATE TABLE IF NOT EXISTS telegram_bot_links (
    chat_id VARCHAR(191) PRIMARY KEY,
    user_id VARCHAR(191) NOT NULL UNIQUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS telegram_link_codes (
    code_hash VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(191) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS telegram_bot_actions (
    update_id VARCHAR(191) PRIMARY KEY,
    action_type VARCHAR(50) NOT NULL,
    result_id VARCHAR(191) NULL,
    result_value VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);

  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const adminIds = new Set(String(process.env.TELEGRAM_ADMIN_IDS || '').split(',').map(x => x.trim()).filter(x => /^\d+$/.test(x)));
  const enabled = Boolean(token && /^[A-Za-z0-9_-]{32,256}$/.test(secret));

  async function call(method, payload = {}) {
    if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
    const response = await fetch(`${API_BASE}/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok !== true) throw new Error(`Telegram ${method} failed (${response.status})`);
    return data.result;
  }

  async function send(chatId, text, keyboard = null) {
    const payload = { chat_id: String(chatId), text: clean(text, 3900), disable_web_page_preview: true };
    if (keyboard) payload.reply_markup = { inline_keyboard: keyboard };
    return call('sendMessage', payload);
  }

  const homeKeyboard = [[{ text: '🎮 بازی‌ها', callback_data: '/games' }, { text: '📦 پک‌ها', callback_data: '/packs' }], [{ text: '🛒 سفارش‌های من', callback_data: '/orders' }, { text: '👤 حساب من', callback_data: '/account' }], [{ text: '🎫 پشتیبانی', callback_data: '/help' }]];
  async function linkedUser(chatId) {
    return db.get("SELECT u.id,u.username,u.email,u.role,u.status FROM telegram_bot_links l JOIN users u ON u.id=l.user_id WHERE l.chat_id=? AND u.status='active'", [String(chatId)]);
  }
  async function isAdmin(chatId, senderId) {
    if (!adminIds.has(String(senderId))) return false;
    const user = await linkedUser(chatId);
    return Boolean(user && user.role === 'admin' && user.status === 'active');
  }
  async function showList(chatId, kind) {
    if (kind === 'games') {
      const rows = await db.all("SELECT id,name,console,platform FROM games WHERE status='published' AND access_level='public' ORDER BY created_at DESC LIMIT 8");
      return send(chatId, rows.length ? '🎮 بازی‌های منتشرشده\n\n' + rows.map((x,i)=>`${i+1}. ${clean(x.name,150)}\nشناسه: ${x.id}${x.console ? `\nکنسول: ${x.console}` : ''}${x.platform ? `\nپلتفرم: ${x.platform}` : ''}`).join('\n\n') : 'فعلاً بازی منتشرشده‌ای وجود ندارد.', homeKeyboard);
    }
    const rows = await db.all("SELECT id,name,price,old_price FROM packs WHERE status='published' AND access_level='public' ORDER BY created_at DESC LIMIT 8");
    return send(chatId, rows.length ? '📦 پک‌های منتشرشده\n\n' + rows.map((x,i)=>`${i+1}. ${clean(x.name,150)}\nشناسه: ${x.id}\nقیمت: ${Number(x.price||0).toLocaleString('fa-IR')} تومان`).join('\n\n') + '\n\nبرای سفارش: /buy شناسه_پک' : 'فعلاً پکی منتشر نشده است.', homeKeyboard);
  }
  async function linkAccount(chatId, code) {
    if (!code || !/^[A-Za-z0-9_-]{8,100}$/.test(code)) return send(chatId, 'کد اتصال معتبر نیست. از پروفایل سایت یک کد جدید بگیر و /link کد را بفرست.');
    const row = await db.get('SELECT code_hash,user_id FROM telegram_link_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP', [sha256(code)]);
    if (!row) return send(chatId, 'کد اتصال نامعتبر یا منقضی شده است. از سایت کد تازه بگیر.');
    await db.transaction(async tx => {
      const claimed = await tx.run('UPDATE telegram_link_codes SET used_at=CURRENT_TIMESTAMP WHERE code_hash=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP', [row.code_hash]);
      if (!affected(claimed)) throw new Error('TELEGRAM_LINK_CODE_ALREADY_USED');
      await tx.run('DELETE FROM telegram_bot_links WHERE user_id=? OR chat_id=?', [row.user_id, String(chatId)]);
      await tx.run('INSERT INTO telegram_bot_links (chat_id,user_id) VALUES (?,?)', [String(chatId), row.user_id]);
    });
    return send(chatId, 'حساب GALAXY STUDIO با موفقیت به تلگرام متصل شد. ✅', homeKeyboard);
  }
  async function createOrder(chatId, user, packId, eventId) {
    const pack = await db.get("SELECT id,name,price,status,access_level FROM packs WHERE id=? AND status='published' AND access_level='public'", [packId]);
    if (!pack) return send(chatId, 'پک پیدا نشد یا منتشر نیست. برای دیدن پک‌ها /packs را بفرست.');
    const amount = Number(pack.price || 0);
    if (!Number.isSafeInteger(amount) || amount <= 0) return send(chatId, 'قیمت این پک برای پرداخت معتبر نیست؛ از پشتیبانی سایت کمک بگیر.');
    let orderId = '';
    let duplicate = false;
    await db.transaction(async tx => {
      const claim = await tx.run('INSERT INTO telegram_bot_actions (update_id,action_type) VALUES (?,?) ON CONFLICT(update_id) DO NOTHING', [String(eventId), 'order_create']);
      if (!affected(claim)) {
        const prior = await tx.get('SELECT action_type,result_id FROM telegram_bot_actions WHERE update_id=?', [String(eventId)]);
        if (prior?.action_type === 'order_create' && prior.result_id) { orderId = String(prior.result_id); duplicate = true; return; }
        throw new Error('TELEGRAM_UPDATE_ALREADY_CLAIMED');
      }
      orderId = crypto.randomUUID();
      await tx.run('INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,receipt,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [orderId, user.id, user.username, user.email, 'pack', pack.id, pack.name, amount, 'pending', '', 'سفارش از ربات تلگرام']);
      await tx.run('UPDATE telegram_bot_actions SET result_id=?,result_value=? WHERE update_id=?', [orderId, pack.id, String(eventId)]);
    });
    const existing = duplicate ? await db.get('SELECT id,item_name,amount FROM orders WHERE id=? AND user_id=?', [orderId, user.id]) : { id: orderId, item_name: pack.name, amount };
    if (!existing) return send(chatId, 'سفارش قبلی پیدا نشد؛ لطفاً از سایت یا پشتیبانی پیگیری کن.');
    let payment = null;
    if (typeof startPaymentForUser === 'function') {
      try { payment = await startPaymentForUser(user, orderId); }
      catch (error) { console.error('Telegram payment start failed:', String(error?.message || error).slice(0, 200)); }
    }
    let paymentUrl = '';
    try { const parsed = new URL(String(payment?.body?.payment_url || '')); if (parsed.protocol === 'https:') paymentUrl = parsed.href; } catch {}
    const message = `سفارش ${duplicate ? 'قبلاً ثبت شده' : 'ثبت شد'} ✅\nپک: ${clean(existing.item_name,150)}\nمبلغ: ${Number(existing.amount).toLocaleString('fa-IR')} تومان\nکد سفارش: ${orderId}` + (paymentUrl ? `\n\nلینک پرداخت امن زرین‌پال:\n${paymentUrl}` : `\n\nوضعیت: در انتظار پرداخت. برای ادامه از سایت رسمی استفاده کن${process.env.APP_URL ? `:\n${String(process.env.APP_URL).replace(/\/$/,'')}` : '.'}`);
    return send(chatId, message, homeKeyboard);
  }
  async function createTicket(chatId, user, text, eventId) {
    const [subjectRaw, ...messageParts] = clean(text, 5200).split('|');
    const subject = clean(subjectRaw, 200).trim();
    const description = clean(messageParts.join('|'), 4800).trim();
    if (!subject || description.length < 2) return send(chatId, 'فرمت درست:\n/newticket موضوع | شرح مشکل');
    let ticketId = '';
    await db.transaction(async tx => {
      const claim = await tx.run('INSERT INTO telegram_bot_actions (update_id,action_type) VALUES (?,?) ON CONFLICT(update_id) DO NOTHING', [String(eventId), 'ticket_create']);
      if (!affected(claim)) {
        const prior = await tx.get('SELECT action_type,result_id FROM telegram_bot_actions WHERE update_id=?', [String(eventId)]);
        if (prior?.action_type === 'ticket_create' && prior.result_id) { ticketId = String(prior.result_id); return; }
        throw new Error('TELEGRAM_UPDATE_ALREADY_CLAIMED');
      }
      ticketId = `GT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      await tx.run("INSERT INTO tickets (id,user_id,subject,type,description,priority,status) VALUES (?,?,?,?,?,?,?)", [ticketId, user.id, subject, 'telegram', description, 'normal', 'investigating']);
      await tx.run('UPDATE telegram_bot_actions SET result_id=?,result_value=? WHERE update_id=?', [ticketId, 'ticket', String(eventId)]);
    });
    const admins = await db.all("SELECT l.chat_id FROM telegram_bot_links l JOIN users u ON u.id=l.user_id WHERE u.role='admin' AND u.status='active'");
    for (const admin of admins) { try { await send(admin.chat_id, `🎫 تیکت جدید از تلگرام\nموضوع: ${subject}\nکد: ${ticketId}\nکاربر: ${user.username}`); } catch {} }
    return send(chatId, `تیکت ثبت شد. ✅\nکد پیگیری: ${ticketId}`, homeKeyboard);
  }
  async function handle(chatId, senderId, text, eventId) {
    const raw = clean(text, 5000).trim();
    const [first, ...rest] = raw.split(/\s+/);
    const command = String(first || '').split('@')[0].toLowerCase();
    const arg = rest.join(' ').trim();
    if (command === '/start' || command === '/help') return send(chatId, 'به GALAXY STUDIO خوش آمدی 🎮\n\nفرمان‌ها:\n/games — بازی‌ها\n/packs — پک‌ها\n/link کد — اتصال حساب سایت\n/account — حساب متصل‌شده\n/orders — سفارش‌ها\n/buy شناسه_پک — ثبت سفارش\n/newticket موضوع | پیام — پشتیبانی', homeKeyboard);
    if (command === '/games') return showList(chatId, 'games');
    if (command === '/packs') return showList(chatId, 'packs');
    if (command === '/link') return linkAccount(chatId, arg);
    if (command === '/unlink') { await db.run('DELETE FROM telegram_bot_links WHERE chat_id=?', [String(chatId)]); return send(chatId, 'اتصال حساب تلگرام قطع شد.', homeKeyboard); }
    if (command === '/account') {
      const user = await linkedUser(chatId);
      if (!user) return send(chatId, 'حسابی متصل نیست. از پروفایل سایت کد اتصال بگیر و /link کد را بفرست.', homeKeyboard);
      const [orders, tickets] = await Promise.all([db.get('SELECT COUNT(*) count FROM orders WHERE user_id=?',[user.id]), db.get('SELECT COUNT(*) count FROM tickets WHERE user_id=?',[user.id])]);
      return send(chatId, `👤 حساب متصل است\nنام کاربری: ${user.username}\nسفارش‌ها: ${Number(orders?.count||0)}\nتیکت‌ها: ${Number(tickets?.count||0)}`, homeKeyboard);
    }
    if (command === '/orders') {
      const user = await linkedUser(chatId); if (!user) return send(chatId, 'ابتدا حساب سایت را با /link کد متصل کن.', homeKeyboard);
      const rows = await db.all('SELECT id,item_name,amount,status,delivery_status,delivery_code,created_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 8',[user.id]);
      return send(chatId, rows.length ? '🛒 سفارش‌های اخیر\n\n'+rows.map(o=>`${clean(o.item_name||'سفارش',150)}\nکد: ${o.id}\nمبلغ: ${Number(o.amount||0).toLocaleString('fa-IR')} تومان\nپرداخت: ${o.status}\nتحویل: ${o.delivery_status||'none'}${o.delivery_code?`\nکد دریافت: ${o.delivery_code}`:''}`).join('\n\n') : 'هنوز سفارشی ثبت نکرده‌ای.', homeKeyboard);
    }
    if (command === '/buy') {
      const user = await linkedUser(chatId); if (!user) return send(chatId, 'برای خرید ابتدا حساب سایت را با /link کد متصل کن.', homeKeyboard);
      if (!arg) return showList(chatId, 'packs');
      return createOrder(chatId, user, arg, eventId);
    }
    if (command === '/newticket') {
      const user = await linkedUser(chatId); if (!user) return send(chatId, 'برای پشتیبانی ابتدا حساب سایت را با /link کد متصل کن.', homeKeyboard);
      return createTicket(chatId, user, arg, eventId);
    }
    if (command === '/adminusers' || command === '/admincontent') {
      if (!(await isAdmin(chatId, senderId))) return send(chatId, 'این فرمان فقط برای مدیر مجاز و متصل به حساب فعال سایت است.');
      if (command === '/adminusers') {
        const q = clean(arg, 100); if (!q) return send(chatId, 'فرمت: /adminusers عبارت');
        const rows = await db.all("SELECT id,username,role,status,created_at FROM users WHERE username LIKE ? OR id LIKE ? ORDER BY created_at DESC LIMIT 8", [`%${q}%`,`%${q}%`]);
        return send(chatId, rows.length ? rows.map(u=>`${u.username} — ${u.role}/${u.status} — ${u.id}`).join('\n') : 'کاربری پیدا نشد.');
      }
      const kind = ['games','packs','news','tutorials'].includes(arg) ? arg : '';
      if (!kind) return send(chatId, 'فرمت: /admincontent games|packs|news|tutorials');
      const table = kind === 'games' || kind === 'packs' ? kind : kind;
      const titleCol = kind === 'news' || kind === 'tutorials' ? 'title' : 'name';
      const rows = await db.all(`SELECT id,${titleCol} title,status FROM ${table} ORDER BY created_at DESC LIMIT 8`);
      return send(chatId, rows.length ? rows.map(x=>`${clean(x.title,150)} — ${x.status} — ${x.id}`).join('\n') : 'محتوایی پیدا نشد.');
    }
    return send(chatId, 'این فرمان را نمی‌شناسم. /help را بفرست.', homeKeyboard);
  }

  app.post('/api/telegram/webhook', async (req, res) => {
    const supplied = req.get ? req.get('X-Telegram-Bot-Api-Secret-Token') : req.headers?.['x-telegram-bot-api-secret-token'];
    if (!enabled || !equalSecret(supplied, secret)) return res.status(404).json({ ok: false });
    const update = req.body || {};
    const eventId = String(update.update_id ?? update.callback_query?.id ?? '');
    const message = update.message || update.edited_message;
    const callback = update.callback_query;
    const chat = message?.chat || callback?.message?.chat;
    const sender = message?.from || callback?.from;
    const text = message?.text || callback?.data || '';
    if (!eventId || !chat?.id || !sender?.id || !text || chat.type !== 'private' || String(chat.id) !== String(sender.id)) return res.status(200).json({ ok: true, ignored: true });
    try {
      if (callback?.id) await call('answerCallbackQuery', { callback_query_id: callback.id });
      await handle(chat.id, sender.id, text, eventId);
      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error('Telegram update failed:', String(error?.message || error).slice(0, 250));
      return res.status(500).json({ ok: false });
    }
  });

  app.post('/api/telegram/link-code', requireAuth, async (req, res) => {
    const code = crypto.randomBytes(12).toString('base64url');
    const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await db.run('UPDATE telegram_link_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL', [req.user.id]);
    await db.run('INSERT INTO telegram_link_codes (code_hash,user_id,expires_at) VALUES (?,?,?)', [sha256(code), req.user.id, expires]);
    res.json({ ok: true, code, expires_in_seconds: 600, instruction: `/link ${code}` });
  });
  app.post('/api/telegram/unlink', requireAuth, async (req, res) => {
    await db.run('DELETE FROM telegram_bot_links WHERE user_id=?', [req.user.id]);
    await db.run('UPDATE telegram_link_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  });
  app.get('/api/telegram/status', (_req, res) => res.json({ enabled, configured: Boolean(token && secret), webhook_path: enabled ? '/api/telegram/webhook' : null }));
  console.log(`Telegram bot routes loaded (${enabled ? 'configured' : 'waiting for TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET'})`);
  return {
    async notifyUser(userId, message) {
      const link = await db.get('SELECT chat_id FROM telegram_bot_links WHERE user_id=?', [String(userId)]);
      if (!link?.chat_id) return false;
      await send(link.chat_id, message, homeKeyboard);
      return true;
    }
  };
}
