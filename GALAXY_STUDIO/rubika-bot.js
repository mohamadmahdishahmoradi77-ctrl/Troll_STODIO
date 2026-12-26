import crypto from 'node:crypto';

const API_BASE = 'https://botapi.rubika.ir/v3';
const text = (v, max = 1000) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const escapeText = value => String(value ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function keypad(rows) {
  return {
    rows: rows.map(row => ({ buttons: row.map(([id, button_text]) => ({ id, type: 'Simple', button_text })) })),
    resize_keyboard: true,
    on_time_keyboard: false
  };
}

export async function setupRubikaBot(app, { db, requireAuth, startPaymentForUser, createDraftContentForAdmin, updateContentDraftForAdmin, publishDraftContentForAdmin, deleteContentForAdmin, updateAdminUser, closeAdminTicket, updateAdminOrderStatus }) {
  await db.run(`CREATE TABLE IF NOT EXISTS rubika_bot_links (
    chat_id VARCHAR(191) PRIMARY KEY,
    user_id VARCHAR(191) NOT NULL UNIQUE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS rubika_link_codes (
    code_hash VARCHAR(64) PRIMARY KEY,
    user_id VARCHAR(191) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS rubika_bot_queue (
    message_id VARCHAR(191) PRIMARY KEY,
    chat_id VARCHAR(191) NOT NULL,
    sender_id VARCHAR(191) NOT NULL,
    message_text TEXT,
    button_id VARCHAR(191),
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error VARCHAR(500),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    processed_at TIMESTAMP NULL
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS rubika_bot_actions (
    message_id VARCHAR(191) PRIMARY KEY,
    action_type VARCHAR(50) NOT NULL,
    result_id VARCHAR(191),
    result_value VARCHAR(50),
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  await db.run(`CREATE TABLE IF NOT EXISTS rubika_bot_delete_confirmations (
    token_hash VARCHAR(64) PRIMARY KEY,
    chat_id VARCHAR(191) NOT NULL,
    sender_id VARCHAR(191) NOT NULL,
    content_type VARCHAR(30) NOT NULL,
    content_id VARCHAR(191) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    used_at TIMESTAMP NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  // Do not reset every processing row during startup: cPanel/Passenger may run
  // overlapping workers, and another live process could still own a fresh claim.
  // Only recover claims that have been stale long enough; the queue worker repeats
  // this guarded recovery while running. A five-minute window avoids reclaiming a
  // slow but live job after a transient database/API delay.
  const startupStaleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  await db.run("UPDATE rubika_bot_queue SET attempts=attempts+1, status=CASE WHEN attempts+1>=5 THEN 'failed' ELSE 'pending' END, last_error=CASE WHEN attempts+1>=5 THEN 'Worker stopped repeatedly before finishing this message' ELSE last_error END, message_text=CASE WHEN attempts+1>=5 THEN NULL ELSE message_text END, button_id=CASE WHEN attempts+1>=5 THEN NULL ELSE button_id END, updated_at=CURRENT_TIMESTAMP WHERE status='processing' AND updated_at < ?", [startupStaleCutoff]);

  const token = String(process.env.RUBIKA_BOT_TOKEN || '').trim();
  const webhookSecret = String(process.env.RUBIKA_WEBHOOK_SECRET || '').trim();
  const adminIds = new Set(String(process.env.RUBIKA_ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean));
  const appUrl = String(process.env.APP_URL || '').replace(/\/$/, '');
  const enabled = Boolean(token && webhookSecret && appUrl.startsWith('https://'));

  async function call(method, payload) {
    if (!token) throw new Error('RUBIKA_BOT_TOKEN is not configured');
    const response = await fetch(`${API_BASE}/${encodeURIComponent(token)}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(12000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status === 'ERROR' || data.ok === false) throw new Error(`Rubika ${method} failed (${response.status})`);
    return data;
  }

  async function isPrivateChat(chatId) {
    const result = await call('getChat', { chat_id: String(chatId) });
    const chat = result.chat || result.data?.chat || result.data || result;
    const kind = String(chat.chat_type || chat.type || chat.kind || '').toLowerCase();
    // Fail closed: account linking must not expose private account data in a group/channel.
    return ['user', 'private', 'direct', 'privatechat', 'private_chat'].includes(kind);
  }

  async function send(chatId, message, rows = [[['home', '🏠 منوی اصلی']]]) {
    if (!chatId) return;
    return call('sendMessage', { chat_id: String(chatId), text: text(message, 3500), chat_keypad: keypad(rows) });
  }

  function mainRows(isAdmin = false) {
    const rows = [
      [['games', '🎮 بازی‌ها'], ['packs', '📦 پک‌ها']],
      [['news', '📰 اخبار'], ['tutorials', '📚 آموزش‌ها']],
      [['search', '🔎 جست‌وجو'], ['favorites', '☆ علاقه‌مندی‌ها']],
      [['buy', '🛍 خرید پک'], ['account', '👤 حساب من']],
      [['orders', '🛒 سفارش‌ها'], ['tickets', '🎫 پشتیبانی']],
    ];
    if (isAdmin) rows.push([['admin', '🛡 مدیریت']]);
    return rows;
  }

  async function priorAction(tx, eventId, actionType) {
    if (!eventId) return null;
    const action = await tx.get('SELECT action_type,result_id,result_value FROM rubika_bot_actions WHERE message_id=?', [String(eventId)]);
    return action && action.action_type === actionType ? action : null;
  }

  async function saveAction(tx, eventId, actionType, resultId = null, resultValue = null) {
    if (!eventId) return;
    await tx.run('INSERT INTO rubika_bot_actions (message_id,action_type,result_id,result_value) VALUES (?,?,?,?) ON CONFLICT(message_id) DO NOTHING', [String(eventId), actionType, resultId, resultValue]);
  }

  async function linkedUser(chatId) {
    return db.get("SELECT u.id,u.username,u.email,u.role,u.status FROM rubika_bot_links l JOIN users u ON u.id=l.user_id WHERE l.chat_id=? AND u.status='active'", [String(chatId)]);
  }

  async function isAdmin(chatId, senderId = chatId) {
    if (!adminIds.has(String(senderId))) return false;
    const u = await linkedUser(chatId);
    return Boolean(u && ['admin','owner'].includes(u.role) && u.status === 'active');
  }

  async function isOwner(chatId, senderId = chatId) {
    if (!adminIds.has(String(senderId))) return false;
    const u = await linkedUser(chatId);
    return Boolean(u && u.role === 'owner' && u.status === 'active');
  }

  async function home(chatId, senderId = chatId) {
    const admin = await isAdmin(chatId, senderId);
    await send(chatId, `سلام به GALAXY STUDIO خوش اومدی 🎮\n\nاز منو یکی از بخش‌ها رو انتخاب کن.\n${enabled ? '' : 'نکته: تنظیمات کامل ربات هنوز روی سرور فعال نشده است.'}`, mainRows(admin));
  }

  async function showList(chatId, kind) {
    const queries = {
      games: ["SELECT id,name,short_description,console,platform FROM games WHERE status='published' AND access_level='public' ORDER BY created_at DESC LIMIT 8", '🎮 بازی‌های جدید'],
      packs: ["SELECT id,name,short,description,price,old_price FROM packs WHERE status='published' AND access_level='public' ORDER BY created_at DESC LIMIT 8", '📦 پک‌های موجود'],
      news: ["SELECT id,title,summary,published_at FROM news WHERE status='published' AND access_level='public' ORDER BY COALESCE(published_at,created_at) DESC LIMIT 8", '📰 آخرین اخبار'],
      tutorials: ["SELECT id,title,category FROM tutorials WHERE status='published' AND access_level='public' ORDER BY COALESCE(published_at,created_at) DESC LIMIT 8", '📚 آموزش‌ها']
    };
    const entry = queries[kind];
    if (!entry) return home(chatId);
    const rows = await db.all(entry[0]);
    if (!rows.length) return send(chatId, `${entry[1]}\n\nفعلاً موردی برای نمایش وجود ندارد.`, [[['home', '🏠 منوی اصلی']]]);
    const lines = rows.map((item, i) => {
      const title = item.name || item.title || 'بدون عنوان';
      const extra = kind === 'games' ? [item.console, item.platform].filter(Boolean).join(' · ')
        : kind === 'packs' ? `قیمت: ${item.price == null ? 'تماس بگیرید' : Number(item.price).toLocaleString('fa-IR') + ' تومان'}`
        : kind === 'news' ? text(item.summary, 150)
        : text(item.category, 80);
      return `${i + 1}. ${escapeText(title)}\n   شناسه: ${escapeText(item.id)}${extra ? `\n   ${escapeText(extra)}` : ''}`;
    });
    await send(chatId, `${entry[1]}\n\n${lines.join('\n\n')}\n\nبرای جست‌وجو از دکمهٔ «جست‌وجو» استفاده کن.`, [[['search', '🔎 جست‌وجو'], ['home', '🏠 منوی اصلی']]]);
  }

  async function searchContent(chatId, term) {
    const q = text(term, 100);
    if (q.length < 2) return send(chatId, 'برای جست‌وجو، دستور زیر را بفرست:\n/search نام بازی یا پک', [[['home', '🏠 منوی اصلی']]]);
    const like = `%${q}%`;
    const [games, packs, news, tutorials] = await Promise.all([
      db.all("SELECT id,name,console,platform FROM games WHERE status='published' AND access_level='public' AND (name LIKE ? OR COALESCE(tags,'') LIKE ? OR COALESCE(description,'') LIKE ?) LIMIT 4", [like, like, like]),
      db.all("SELECT id,name,price FROM packs WHERE status='published' AND access_level='public' AND (name LIKE ? OR COALESCE(short,'') LIKE ? OR COALESCE(description,'') LIKE ?) LIMIT 4", [like, like, like]),
      db.all("SELECT title,summary FROM news WHERE status='published' AND access_level='public' AND (title LIKE ? OR COALESCE(summary,'') LIKE ?) ORDER BY COALESCE(published_at,created_at) DESC LIMIT 3", [like, like]),
      db.all("SELECT title,category FROM tutorials WHERE status='published' AND access_level='public' AND (title LIKE ? OR COALESCE(category,'') LIKE ? OR COALESCE(content,'') LIKE ?) ORDER BY COALESCE(published_at,created_at) DESC LIMIT 3", [like, like, like])
    ]);
    const out = [];
    if (games.length) out.push('🎮 بازی‌ها\n' + games.map(x => `• ${escapeText(x.name)} — شناسه: ${escapeText(x.id)}${x.console ? ` (${escapeText(x.console)})` : ''}`).join('\n'));
    if (packs.length) out.push('📦 پک‌ها\n' + packs.map(x => `• ${escapeText(x.name)} — شناسه: ${escapeText(x.id)}${x.price != null ? ` — ${Number(x.price).toLocaleString('fa-IR')} تومان` : ''}`).join('\n'));
    if (news.length) out.push('📰 اخبار\n' + news.map(x => `• ${escapeText(x.title)}`).join('\n'));
    if (tutorials.length) out.push('📚 آموزش‌ها\n' + tutorials.map(x => `• ${escapeText(x.title)}`).join('\n'));
    await send(chatId, out.length ? `نتایج جست‌وجوی «${escapeText(q)}»\n\n${out.join('\n\n')}` : `برای «${escapeText(q)}» نتیجه‌ای پیدا نشد.`, [[['search', '🔎 جست‌وجوی دوباره'], ['home', '🏠 منوی اصلی']]]);
  }

  async function showAccount(chatId) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای اتصال حساب، وارد سایت GALAXY STUDIO شو و از صفحهٔ پروفایل گزینهٔ «اتصال روبیکا» را بزن؛ کد یک‌بارمصرف را اینجا با دستور زیر بفرست:\n/link کد', [[['home', '🏠 منوی اصلی']]]);
    const [orders, tickets] = await Promise.all([
      db.get('SELECT COUNT(*) count FROM orders WHERE user_id=?', [user.id]),
      db.get('SELECT COUNT(*) count FROM tickets WHERE user_id=?', [user.id])
    ]);
    await send(chatId, `👤 حساب متصل‌شده\nنام کاربری: ${escapeText(user.username)}\nسفارش‌ها: ${Number(orders?.count || 0)}\nتیکت‌ها: ${Number(tickets?.count || 0)}`, [[['orders', '🛒 سفارش‌ها'], ['tickets', '🎫 پشتیبانی']], [['unlink', 'قطع اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
  }

  async function showFavorites(chatId) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای دیدن علاقه‌مندی‌ها ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const rows = await db.all("SELECT g.id,g.name,g.console FROM games g JOIN favorites f ON f.game_id=g.id WHERE f.user_id=? AND g.access_level='public' ORDER BY f.created_at DESC LIMIT 15", [user.id]);
    return send(chatId, rows.length ? '☆ علاقه‌مندی‌های تو\n\n' + rows.map(g => `• ${escapeText(g.name)} — شناسه: ${escapeText(g.id)}${g.console ? ` (${escapeText(g.console)})` : ''}`).join('\n') + '\n\nبرای حذف/افزودن بازی: /favorite شناسه' : 'هنوز بازی‌ای به علاقه‌مندی‌ها اضافه نکرده‌ای.\nبرای افزودن: /favorite شناسه', [[['games', '🎮 بازی‌ها'], ['home', '🏠 منوی اصلی']]]);
  }

  async function toggleFavorite(chatId, gameId, eventId = '') {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای مدیریت علاقه‌مندی‌ها ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const id = text(gameId, 100);
    if (!(await db.get("SELECT id FROM games WHERE id=? AND status='published' AND access_level='public'", [id]))) return send(chatId, 'شناسهٔ بازی معتبر نیست. از فهرست بازی‌ها شناسه را بردار.');
    let resultValue = '';
    let wasDuplicate = false;
    await db.transaction(async tx => {
      const previous = await priorAction(tx, eventId, 'favorite_toggle');
      if (previous) { resultValue = String(previous.result_value || ''); wasDuplicate = true; return; }
      const current = await tx.get('SELECT 1 FROM favorites WHERE user_id=? AND game_id=?', [user.id, id]);
      if (current) {
        await tx.run('DELETE FROM favorites WHERE user_id=? AND game_id=?', [user.id, id]);
        resultValue = 'removed';
      } else {
        await tx.run('INSERT INTO favorites (user_id,game_id) VALUES (?,?) ON CONFLICT(user_id,game_id) DO NOTHING', [user.id, id]);
        resultValue = 'added';
      }
      await saveAction(tx, eventId, 'favorite_toggle', id, resultValue);
    });
    if (wasDuplicate) return send(chatId, 'این دستور قبلاً اجرا شده؛ تغییری دوباره اعمال نشد.', [[['favorites', '☆ علاقه‌مندی‌ها'], ['home', '🏠 منوی اصلی']]]);
    return send(chatId, resultValue === 'removed' ? 'بازی از علاقه‌مندی‌ها حذف شد.' : 'بازی به علاقه‌مندی‌ها اضافه شد ✓', [[['favorites', '☆ علاقه‌مندی‌ها'], ['home', '🏠 منوی اصلی']]]);
  }

  async function rateContent(chatId, kind, content) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای ثبت امتیاز ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const parts = text(content, 250).split(/\s+/);
    const id = text(parts[0], 100), rating = Number(parts[1]);
    if (!id || !Number.isInteger(rating) || rating < 1 || rating > 5) return send(chatId, 'فرمت: /rate game شناسه 1 تا 5 یا /rate pack شناسه 1 تا 5');
    if (kind === 'game') {
      if (!(await db.get("SELECT id FROM games WHERE id=? AND status='published' AND access_level='public'", [id]))) return send(chatId, 'بازی پیدا نشد.');
      await db.run('INSERT INTO ratings (user_id,game_id,rating) VALUES (?,?,?) ON CONFLICT(user_id,game_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=CURRENT_TIMESTAMP', [user.id, id, rating]);
    } else if (kind === 'pack') {
      if (!(await db.get("SELECT id FROM packs WHERE id=? AND status='published' AND access_level='public'", [id]))) return send(chatId, 'پک پیدا نشد.');
      await db.run('INSERT INTO pack_ratings (user_id,pack_id,rating) VALUES (?,?,?) ON CONFLICT(user_id,pack_id) DO UPDATE SET rating=EXCLUDED.rating,updated_at=CURRENT_TIMESTAMP', [user.id, id, rating]);
    } else return send(chatId, 'نوع محتوا باید game یا pack باشد.');
    return send(chatId, `امتیاز ${rating} از ۵ ثبت شد ✓`);
  }

  async function reviewContent(chatId, content, eventId = '') {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای ثبت دیدگاه ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const split = text(content, 3300).split('|');
    const head = text(split.shift(), 150).split(/\s+/);
    const kind = head[0], id = text(head[1], 100), body = text(split.join('|'), 3000);
    if (!['game', 'pack'].includes(kind) || !id || body.length < 2) return send(chatId, 'فرمت: /review game شناسه | متن دیدگاه\nیا /review pack شناسه | متن دیدگاه');
    const table = kind === 'game' ? 'games' : 'packs';
    if (!(await db.get(`SELECT id FROM ${table} WHERE id=? AND status='published' AND access_level='public' AND access_level='public'`, [id]))) return send(chatId, kind === 'game' ? 'بازی پیدا نشد.' : 'پک پیدا نشد.');
    let duplicate = false;
    await db.transaction(async tx => {
      const previous = await priorAction(tx, eventId, 'review_create');
      if (previous) { duplicate = true; return; }
      const reviewId = crypto.randomUUID();
      if (kind === 'game') await tx.run('INSERT INTO reviews (id,user_id,game_id,body) VALUES (?,?,?,?)', [reviewId, user.id, id, body]);
      else await tx.run('INSERT INTO pack_reviews (id,user_id,pack_id,body) VALUES (?,?,?,?)', [reviewId, user.id, id, body]);
      await saveAction(tx, eventId, 'review_create', reviewId, kind);
    });
    return send(chatId, duplicate ? 'این دیدگاه قبلاً ثبت شده است.' : 'دیدگاه ثبت شد و پس از بررسی مدیریت منتشر می‌شود.');
  }

  async function buyPack(chatId, content = '', eventId = '') {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای ثبت سفارش ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const packId = text(content, 100).trim();
    if (!packId) {
      const packs = await db.all("SELECT id,name,price,old_price FROM packs WHERE status='published' AND access_level='public' ORDER BY created_at DESC LIMIT 12");
      if (!packs.length) return send(chatId, 'فعلاً پک قابل خریدی وجود ندارد.', [[['home', '🏠 منوی اصلی']]]);
      const list = packs.map((p, i) => `${i + 1}. ${escapeText(p.name)}\n   شناسه: ${escapeText(p.id)}\n   قیمت: ${Number(p.price || 0).toLocaleString('fa-IR')} تومان${Number(p.old_price || 0) > Number(p.price || 0) ? ` (قیمت قبلی ${Number(p.old_price).toLocaleString('fa-IR')})` : ''}`).join('\n\n');
      return send(chatId, `🛍 انتخاب پک برای سفارش\n\n${list}\n\nبرای ثبت سفارش بفرست:\n/buy شناسه_پک\nپرداخت از مسیر رسمی سایت انجام می‌شود.`, [[['packs', '📦 مشاهدهٔ پک‌ها'], ['orders', '🛒 سفارش‌های من']]]);
    }
    const pack = await db.get("SELECT id,name,price,status,access_level FROM packs WHERE id=? AND status='published' AND access_level='public'", [packId]);
    if (!pack) return send(chatId, 'پک پیدا نشد یا در حال حاضر منتشر نیست. برای انتخاب شناسهٔ درست از /buy استفاده کن.');
    let amount = Number(pack.price || 0);
    let packName = String(pack.name || 'پک');
    if (!Number.isSafeInteger(amount) || amount <= 0) return send(chatId, 'این پک قیمت قابل پرداخت معتبری ندارد؛ لطفاً از مدیریت سایت پیگیری کن.');
    let orderId = '';
    let duplicate = false;
    await db.transaction(async tx => {
      const previous = await priorAction(tx, eventId, 'order_create');
      if (previous?.result_id) { orderId = String(previous.result_id); duplicate = true; return; }
      orderId = crypto.randomUUID();
      await tx.run('INSERT INTO orders (id,user_id,customer_name,customer_contact,item_type,item_id,item_name,amount,status,receipt,note) VALUES (?,?,?,?,?,?,?,?,?,?,?)', [orderId, user.id, user.username, user.email, 'pack', pack.id, pack.name, amount, 'pending', '', 'سفارش از ربات روبیکا']);
      await saveAction(tx, eventId, 'order_create', orderId, pack.id);
    });
    if (duplicate) {
      const existingOrder = await db.get('SELECT id,item_name,amount FROM orders WHERE id=? AND user_id=?', [orderId, user.id]);
      if (!existingOrder) return send(chatId, 'این درخواست قبلاً پردازش شده، اما سفارش آن پیدا نشد؛ لطفاً با پشتیبانی تماس بگیر.');
      amount = Number(existingOrder.amount);
      packName = String(existingOrder.item_name || packName);
    }
    let paymentResult = null;
    if (typeof startPaymentForUser === 'function') {
      try { paymentResult = await startPaymentForUser(user, orderId); }
      catch (error) { console.error('Rubika payment start failed:', String(error?.message || error).slice(0, 200)); }
    }
    const candidatePaymentUrl = String(paymentResult?.body?.payment_url || '').trim();
    let safePaymentUrl = '';
    try { const parsed = new URL(candidatePaymentUrl); if (parsed.protocol === 'https:') safePaymentUrl = candidatePaymentUrl; } catch { /* never send an unvalidated payment URL */ }
    if (paymentResult?.status === 200 && safePaymentUrl) {
      return send(chatId, `سفارش ${duplicate ? 'قبلاً ثبت شده' : 'ثبت شد'} و لینک پرداخت رسمی آماده است ✅\n\nپک: ${escapeText(packName)}\nمبلغ: ${amount.toLocaleString('fa-IR')} تومان\nکد سفارش: ${orderId}\n\nبرای تکمیل پرداخت، لینک امن زرین‌پال را باز کن:\n${safePaymentUrl}\n\nوضعیت سفارش پس از تأیید درگاه به‌روزرسانی می‌شود.`, [[['orders', '🛒 سفارش‌های من'], ['tickets', '🎫 پشتیبانی'], ['home', '🏠 منوی اصلی']]]);
    }
    const site = String(process.env.APP_URL || '').replace(/\/$/, '');
    const reason = paymentResult?.body?.error === 'PAYMENT_GATEWAY_NOT_CONFIGURED' ? '\nدرگاه پرداخت هنوز روی سرور تنظیم نشده است.' : '\nلینک پرداخت در حال حاضر آماده نشد.';
    return send(chatId, `سفارش ${duplicate ? 'قبلاً ثبت شده' : 'ثبت شد'} ✅\n\nپک: ${escapeText(packName)}\nمبلغ: ${amount.toLocaleString('fa-IR')} تومان\nکد سفارش: ${orderId}\nوضعیت: در انتظار پرداخت${reason}\n\nبرای ادامه از سایت رسمی استفاده کن${site ? `:\n${site}` : ''}.`, [[['orders', '🛒 سفارش‌های من'], ['tickets', '🎫 پشتیبانی'], ['home', '🏠 منوی اصلی']]]);
  }

  async function showOrders(chatId) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای مشاهدهٔ سفارش‌ها ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const rows = await db.all('SELECT id,item_name,amount,status,delivery_code,delivery_status,created_at FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 8', [user.id]);
    if (!rows.length) return send(chatId, 'هنوز سفارشی ثبت نکرده‌ای.', [[['home', '🏠 منوی اصلی']]]);
    await send(chatId, '🛒 سفارش‌های اخیر\n\n' + rows.map(o => `• ${escapeText(o.item_name || 'سفارش')}\n  کد: ${escapeText(o.id)}\n  مبلغ: ${Number(o.amount || 0).toLocaleString('fa-IR')} تومان\n  وضعیت پرداخت: ${escapeText(o.status)}\n  وضعیت تحویل: ${escapeText(o.delivery_status || 'none')}${o.delivery_code ? `\n  کد دریافت: ${escapeText(o.delivery_code)}` : ''}\n  تاریخ: ${escapeText(o.created_at)}`).join('\n\n'), [[['tickets', '🎫 پشتیبانی'], ['home', '🏠 منوی اصلی']]]);
  }

  async function showTickets(chatId) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای استفاده از پشتیبانی ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const rows = await db.all('SELECT id,subject,status,created_at FROM tickets WHERE user_id=? ORDER BY created_at DESC LIMIT 8', [user.id]);
    const content = rows.length ? rows.map(t => `• ${escapeText(t.subject)}\n  کد: ${escapeText(t.id)} — ${escapeText(t.status)}`).join('\n\n') : 'هنوز تیکتی ثبت نکرده‌ای.';
    await send(chatId, `🎫 تیکت‌های پشتیبانی\n\n${content}\n\nبرای ثبت تیکت جدید، دستور زیر را در یک پیام بفرست:\n/newticket موضوع | متن پیام`, [[['home', '🏠 منوی اصلی']]]);
  }

  async function newTicket(chatId, content, eventId = '') {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'برای ثبت تیکت ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const split = text(content, 5200).split('|');
    const subject = text(split.shift(), 200);
    const description = text(split.join('|'), 5000);
    if (!subject || description.length < 2) return send(chatId, 'فرمت درست:\n/newticket موضوع | توضیح کامل مشکل');
    let id = '';
    let duplicate = false;
    await db.transaction(async tx => {
      const previous = await priorAction(tx, eventId, 'ticket_create');
      if (previous?.result_id) { id = String(previous.result_id); duplicate = true; return; }
      id = `GT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      await tx.run("INSERT INTO tickets (id,user_id,subject,type,description,priority,status) VALUES (?,?,?,?,?,?,?)", [id, user.id, subject, 'rubika', description, 'normal', 'investigating']);
      await saveAction(tx, eventId, 'ticket_create', id, 'created');
    });
    await send(chatId, `${duplicate ? 'این تیکت قبلاً ثبت شده است' : 'تیکت ثبت شد'} ✅\nکد پیگیری: ${id}`, [[['tickets', '🎫 تیکت‌های من'], ['home', '🏠 منوی اصلی']]]);
    await notifyLinkedAdmins(`📨 تیکت ${duplicate ? 'ثبت‌شده' : 'جدید'}\nکد: ${id}\nموضوع: ${escapeText(subject)}\nکاربر: ${escapeText(user.username)}\nبرای دیدن تیکت از /admintickets استفاده کن.`, id);
  }

  async function viewTicket(chatId, ticketId) {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const id = text(ticketId, 100);
    const ticket = await db.get('SELECT id,subject,status,description,created_at FROM tickets WHERE id=? AND user_id=?', [id, user.id]);
    if (!ticket) return send(chatId, 'تیکت پیدا نشد یا متعلق به حساب تو نیست.');
    const messages = await db.all('SELECT is_admin,message,created_at FROM ticket_messages WHERE ticket_id=? ORDER BY created_at ASC LIMIT 20', [id]);
    const history = messages.map(m => `${m.is_admin ? '🛡 پشتیبانی' : '👤 شما'}: ${escapeText(m.message)}`).join('\n\n');
    return send(chatId, `🎫 ${escapeText(ticket.subject)}\nکد: ${ticket.id}\nوضعیت: ${escapeText(ticket.status)}\n\nشرح اولیه: ${escapeText(ticket.description)}${history ? '\n\nپیام‌ها:\n' + history : ''}\n\nبرای پاسخ: /reply ${ticket.id} | متن پیام`, [[['tickets', '🎫 تیکت‌های من'], ['home', '🏠 منوی اصلی']]]);
  }

  async function replyTicket(chatId, content, eventId = '') {
    const user = await linkedUser(chatId);
    if (!user) return send(chatId, 'ابتدا حساب سایتت را متصل کن.', [[['account', '👤 اتصال حساب'], ['home', '🏠 منوی اصلی']]]);
    const parts = text(content, 5200).split('|');
    const id = text(parts.shift(), 100);
    const message = text(parts.join('|'), 5000);
    const ticket = await db.get('SELECT id,status FROM tickets WHERE id=? AND user_id=?', [id, user.id]);
    if (!ticket) return send(chatId, 'تیکت پیدا نشد یا متعلق به حساب تو نیست.');
    if (ticket.status === 'closed') return send(chatId, 'این تیکت بسته شده است و پاسخ جدید نمی‌پذیرد.');
    if (message.length < 2) return send(chatId, 'فرمت: /reply کد تیکت | متن پیام');
    let duplicate = false;
    await db.transaction(async tx => {
      const previous = await priorAction(tx, eventId, 'ticket_reply');
      if (previous) { duplicate = true; return; }
      await tx.run('INSERT INTO ticket_messages (id,ticket_id,user_id,is_admin,message) VALUES (?,?,?,?,?)', [crypto.randomUUID(), id, user.id, 0, message]);
      await tx.run("UPDATE tickets SET status='investigating',updated_at=CURRENT_TIMESTAMP WHERE id=?", [id]);
      await saveAction(tx, eventId, 'ticket_reply', id, 'user');
    });
    if (!duplicate) await notifyLinkedAdmins(`💬 پیام جدید کاربر در تیکت ${id}\nکاربر: ${escapeText(user.username)}\nپیام: ${escapeText(message.slice(0, 700))}\nبرای پاسخ از /adminreply ${id} | متن پاسخ استفاده کن.`, id);
    return send(chatId, duplicate ? `این پیام قبلاً به تیکت ${id} اضافه شده است.` : `پیام به تیکت ${id} اضافه شد.`, [[['tickets', '🎫 تیکت‌های من'], ['home', '🏠 منوی اصلی']]]);
  }

  async function notifyLinkedAdmins(message, ticketId) {
    let admins;
    try {
      admins = await db.all("SELECT l.chat_id FROM rubika_bot_links l JOIN users u ON u.id=l.user_id WHERE u.role IN ('admin','owner') AND u.status='active'");
    } catch (error) {
      // Notification lookup must not fail an already-committed ticket action; the queue
      // would otherwise retry the command and potentially duplicate external side effects.
      console.error('Rubika admin notification lookup failed:', String(error?.message || error).slice(0, 180), ticketId || '');
      return;
    }
    for (const admin of admins) {
      if (!admin?.chat_id) continue;
      try {
        await send(String(admin.chat_id), message, [[['admintickets', '🎫 تیکت‌ها'], ['home', '🏠 منوی اصلی']]]);
      } catch (error) {
        console.error('Rubika admin ticket notification failed:', String(error?.message || error).slice(0, 180), ticketId || '');
      }
    }
  }

  async function adminUsers(chatId, senderId, query = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'این بخش فقط برای مالک سایت فعال است.');
    const q = text(query, 100).trim();
    if (q.length < 2) return send(chatId, 'برای جست‌وجوی کاربر حداقل دو نویسه وارد کن:\n/adminusers نام_کاربری_یا_بخشی_از_ایمیل');
    const like = `%${q}%`;
    const rows = await db.all('SELECT id,username,role,status,created_at FROM users WHERE username LIKE ? OR email LIKE ? ORDER BY created_at DESC LIMIT 10', [like, like]);
    return send(chatId, rows.length ? `👥 نتیجهٔ جست‌وجوی کاربران\n\n${rows.map(u => `• ${escapeText(u.username)}\n  شناسه: ${escapeText(u.id)}\n  نقش: ${escapeText(u.role)} · وضعیت: ${escapeText(u.status)}`).join('\n\n')}` : 'کاربری با این مشخصات پیدا نشد.', [[['admin', '🛡 مدیریت'], ['home', '🏠 منوی اصلی']]]);
  }

  async function adminContent(chatId, senderId, kind = '') {
    if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
    const queries = {
      games: ['SELECT id,name title,status,created_at FROM games ORDER BY created_at DESC LIMIT 10', '🎮 بازی‌ها'],
      packs: ['SELECT id,name title,status,created_at FROM packs ORDER BY created_at DESC LIMIT 10', '📦 پک‌ها'],
      news: ['SELECT id,title,status,created_at FROM news ORDER BY created_at DESC LIMIT 10', '📰 اخبار'],
      tutorials: ['SELECT id,title,status,created_at FROM tutorials ORDER BY created_at DESC LIMIT 10', '📚 آموزش‌ها']
    };
    const selected = queries[text(kind, 30).toLowerCase()];
    if (!selected) return send(chatId, 'نوع محتوا را مشخص کن:\n/admincontent games\n/admincontent packs\n/admincontent news\n/admincontent tutorials');
    const rows = await db.all(selected[0]);
    return send(chatId, rows.length ? `${selected[1]} — آخرین موارد\n\n${rows.map(item => `• ${escapeText(item.title)}\n  شناسه: ${escapeText(item.id)} · وضعیت: ${escapeText(item.status)}`).join('\n\n')}` : 'موردی پیدا نشد.', [[['admin', '🛡 مدیریت'], ['home', '🏠 منوی اصلی']]]);
  }

  async function adminChangeOrderStatus(chatId, senderId, content = '', eventId = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'این بخش فقط برای مالک سایت فعال است.');
    const parts = text(content, 300).split(/\s+/).filter(Boolean);
    const id = text(parts[0], 191), status = text(parts[1], 30).toLowerCase();
    if (!id || !['pending', 'rejected', 'cancelled', 'completed'].includes(status)) return send(chatId, 'فرمت: /adminorderstatus شناسه pending|rejected|cancelled|completed\nبرای جلوگیری از دورزدن درگاه، وضعیت paid فقط از callback زرین‌پال یا پنل سایت ثبت می‌شود.');
    if (typeof updateAdminOrderStatus !== 'function') return send(chatId, 'تغییر وضعیت سفارش روی سرور فعال نیست.');
    const admin = await linkedUser(chatId);
    const result = await updateAdminOrderStatus(admin, id, status, { eventId });
    if (result?.status >= 400 || result?.error) return send(chatId, `تغییر وضعیت انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `وضعیت سفارش به‌روزرسانی شد ✅\nکد: ${escapeText(id)}\nوضعیت: ${status}`, [[['adminorders', '🛒 سفارش‌ها'], ['admin', '🛡 مدیریت']]]);
  }

  async function adminCloseTicket(chatId, senderId, content = '') {
    if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
    const id = text(content, 191).trim();
    if (!id) return send(chatId, 'فرمت: /adminticketclose شناسه_تیکت');
    if (typeof closeAdminTicket !== 'function') return send(chatId, 'بستن تیکت روی سرور فعال نیست.');
    const admin = await linkedUser(chatId);
    const result = await closeAdminTicket(admin, id);
    if (result?.status >= 400 || result?.error) return send(chatId, `بستن تیکت انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, result.body?.alreadyClosed ? `تیکت ${escapeText(id)} از قبل بسته بود.` : `تیکت ${escapeText(id)} بسته شد.`, [[['admintickets', '🎫 تیکت‌ها'], ['admin', '🛡 مدیریت']]]);
  }

  async function adminUserStatus(chatId, senderId, content = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'این بخش فقط برای مالک سایت فعال است.');
    const parts = text(content, 300).split(/\s+/).filter(Boolean);
    const id = text(parts[0], 191), status = text(parts[1], 20).toLowerCase();
    if (!id || !['active', 'blocked'].includes(status)) return send(chatId, 'فرمت: /adminuserstatus شناسه_کاربر active|blocked');
    if (typeof updateAdminUser !== 'function') return send(chatId, 'مدیریت وضعیت کاربران روی سرور فعال نیست.');
    const admin = await linkedUser(chatId);
    const result = await updateAdminUser(admin, id, { status, role: null });
    if (result?.status >= 400 || result?.error) return send(chatId, `تغییر وضعیت انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `وضعیت حساب کاربر تغییر کرد ✅\nشناسه: ${escapeText(id)}\nوضعیت: ${status}\n${status === 'blocked' ? 'نشست‌های فعال کاربر لغو شدند.' : 'حساب کاربر فعال شد.'}`, [[['adminusers', '👥 جست‌وجوی کاربران'], ['admin', '🛡 مدیریت']]]);
  }

  async function adminCreateDraft(chatId, senderId, content = '', eventId = '') {
    if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
    const splitAt = content.indexOf('|');
    if (splitAt < 1) return send(chatId, 'فرمت: /admincontentcreate نوع | JSON\nنمونه: /admincontentcreate packs | {"name":"پک آزمایشی","price":100000}');
    const kind = text(content.slice(0, splitAt), 30).trim().toLowerCase();
    let payload;
    try { payload = JSON.parse(content.slice(splitAt + 1).trim()); }
    catch { return send(chatId, 'JSON معتبر نیست؛ متن را داخل کوتیشن دوتایی قرار بده.'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return send(chatId, 'ورودی باید یک شیء JSON باشد.');
    const admin = await linkedUser(chatId);
    if (typeof createDraftContentForAdmin !== 'function') return send(chatId, 'عملیات ساخت پیش‌نویس روی سرور فعال نیست.');
    const result = await createDraftContentForAdmin(admin, kind, payload, eventId);
    if (result?.status >= 400 || result?.error) return send(chatId, `ساخت پیش‌نویس انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `پیش‌نویس ساخته شد ✅\nنوع: ${kind}\nعنوان: ${escapeText(result.body?.title || '')}\nشناسه: ${escapeText(result.body?.id || '')}\nوضعیت: draft\nبرای انتشار پس از بررسی: /admincontentpublish ${kind} ${result.body?.id}`, [[['admin', '🛡 مدیریت'], ['home', '🏠 منوی اصلی']]]);
  }

  async function adminEditContentDraft(chatId, senderId, content = '', eventId = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'ویرایش محتوای موجود فقط برای مالک سایت فعال است.');
    const splitAt = content.indexOf('|');
    if (splitAt < 1) return send(chatId, 'فرمت: /admincontentedit نوع شناسه | JSON\nنمونه: /admincontentedit packs P-123 | {"price":120000}');
    const head = text(content.slice(0, splitAt), 240).trim().split(/\s+/);
    const kind = text(head[0], 30).toLowerCase(), id = text(head[1], 191);
    if (!id) return send(chatId, 'شناسهٔ محتوا وارد نشده است.');
    let payload;
    try { payload = JSON.parse(content.slice(splitAt + 1).trim()); }
    catch { return send(chatId, 'JSON معتبر نیست؛ متن را داخل کوتیشن دوتایی قرار بده.'); }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return send(chatId, 'ورودی باید یک شیء JSON باشد.');
    const admin = await linkedUser(chatId);
    if (typeof updateContentDraftForAdmin !== 'function') return send(chatId, 'ویرایش محتوا روی سرور فعال نیست.');
    const result = await updateContentDraftForAdmin(admin, kind, id, payload, eventId);
    if (result?.status >= 400 || result?.error) return send(chatId, `ویرایش انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `محتوا به‌روزرسانی و به پیش‌نویس تبدیل شد ✅\nعنوان: ${escapeText(result.body?.title || id)}\nشناسه: ${escapeText(id)}\nوضعیت: draft\nپس از بررسی انتشار بده: /admincontentpublish ${kind} ${id}`, [[['admin', '🛡 مدیریت'], ['home', '🏠 منوی اصلی']]]);
  }

  async function adminPublishDraft(chatId, senderId, content = '', eventId = '') {
    if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
    const parts = text(content, 300).split(/\s+/).filter(Boolean);
    const kind = text(parts[0], 30).toLowerCase(), id = text(parts[1], 191);
    if (!kind || !id) return send(chatId, 'فرمت: /admincontentpublish نوع شناسه');
    const admin = await linkedUser(chatId);
    if (typeof publishDraftContentForAdmin !== 'function') return send(chatId, 'عملیات انتشار روی سرور فعال نیست.');
    const result = await publishDraftContentForAdmin(admin, kind, id, eventId);
    if (result?.status >= 400 || result?.error) return send(chatId, `انتشار انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `محتوا منتشر شد ✅\n${escapeText(result.body?.title || id)}\nشناسه: ${escapeText(id)}`, [[['admincontent', '📚 فهرست محتوا'], ['home', '🏠 منوی اصلی']]]);
  }

  async function requestContentDeletion(chatId, senderId, content = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'حذف محتوا فقط برای مالک سایت فعال است.');
    const parts = text(content, 300).split(/\s+/).filter(Boolean);
    const kind = text(parts[0], 30).toLowerCase(), id = text(parts[1], 191);
    const tables = { games: 'games', packs: 'packs', news: 'news', tutorials: 'tutorials' };
    if (!tables[kind] || !id) return send(chatId, 'فرمت: /admincontentdelete نوع شناسه');
    if (typeof deleteContentForAdmin !== 'function') return send(chatId, 'حذف محتوا روی سرور فعال نیست.');
    const item = await db.get(`SELECT id,name,title FROM ${tables[kind]} WHERE id=?`, [id]);
    if (!item) return send(chatId, 'محتوا پیدا نشد.');
    const token = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 2 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await db.run('INSERT INTO rubika_bot_delete_confirmations (token_hash,chat_id,sender_id,content_type,content_id,expires_at) VALUES (?,?,?,?,?,?)', [hash(token), String(chatId), String(senderId), kind, id, expiresAt]);
    return send(chatId, `⚠️ حذف محتوا غیرقابل بازگشت است.\nنوع: ${kind}\nعنوان: ${escapeText(item.name || item.title || id)}\nشناسه: ${escapeText(id)}\n\nاگر مطمئنی، تا دو دقیقه این فرمان را بفرست:\n/admincontentdelete-confirm ${token}`, [[['admin', '🛡 مدیریت'], ['home', '🏠 منوی اصلی']]]);
  }

  async function confirmContentDeletion(chatId, senderId, content = '', eventId = '') {
    if (!(await isOwner(chatId, senderId))) return send(chatId, 'حذف محتوا فقط برای مالک سایت فعال است.');
    if (eventId) {
      const prior = await db.get('SELECT action_type,result_id FROM rubika_bot_actions WHERE message_id=?', [String(eventId)]);
      if (prior?.action_type === 'admin_content_delete' && prior.result_id) return send(chatId, `محتوا ${escapeText(prior.result_id)} قبلاً حذف شده است.`, [[['admincontent', '📚 فهرست محتوا'], ['home', '🏠 منوی اصلی']]]);
    }
    const token = text(content, 32).trim().toUpperCase();
    if (!/^[A-F0-9]{8}$/.test(token)) return send(chatId, 'کد تأیید معتبر نیست. فرمان را دقیقاً کپی کن.');
    const confirmation = await db.get('SELECT content_type,content_id FROM rubika_bot_delete_confirmations WHERE token_hash=? AND chat_id=? AND sender_id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP', [hash(token), String(chatId), String(senderId)]);
    if (!confirmation) return send(chatId, 'کد تأیید نامعتبر یا منقضی شده است. درخواست حذف جدید بساز.');
    const admin = await linkedUser(chatId);
    const result = await deleteContentForAdmin(admin, confirmation.content_type, confirmation.content_id, { confirmTokenHash: hash(token), chatId, senderId, eventId });
    if (result?.status >= 400 || result?.error) return send(chatId, `حذف انجام نشد: ${text(result.error || 'ERROR', 100)}`);
    return send(chatId, `محتوا حذف شد ✅\n${escapeText(result.body?.title || confirmation.content_id)}\nشناسه: ${escapeText(confirmation.content_id)}`, [[['admincontent', '📚 فهرست محتوا'], ['home', '🏠 منوی اصلی']]]);
  }

  async function adminMenu(chatId, senderId = chatId) {
    if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی مدیریت برای این حساب فعال نیست.', [[['home', '🏠 منوی اصلی']]]);
    const owner = await isOwner(chatId, senderId);
    const basic = '🛡 پنل مدیریت\n\nدسترسی ادمین: افزودن محتوای جدید و پاسخ به تیکت‌های کاربران.\n/admintickets — تیکت‌های کاربران\n/adminticketclose شناسه — بستن تیکت\n/admincontent games|packs|news|tutorials — فهرست محتوا\n/admincontentcreate نوع | JSON — افزودن محتوای جدید\n/admincontentpublish نوع شناسه — انتشار پیش‌نویس ساخته‌شده توسط خودت';
    const ownerText = basic+'\n\nدسترسی مالک: مدیریت کاربران و ادمین‌ها، سفارش‌ها، وضعیت سیستم، ویرایش/حذف محتوا و پشتیبان‌گیری.\n/adminorders — سفارش‌های اخیر\n/adminorderstatus شناسه pending|rejected|cancelled|completed — تغییر وضعیت\n/adminusers عبارت — جست‌وجوی کاربر\n/adminuserstatus شناسه active|blocked — تغییر وضعیت حساب\n/admincontentedit نوع شناسه | JSON — ویرایش محتوا\n/admincontentdelete نوع شناسه — حذف با تأیید دومرحله‌ای';
    const keyboard = owner ? [[['adminorders', '🛒 سفارش‌ها'], ['admintickets', '🎫 تیکت‌ها']], [['admincontent', '📚 محتوا'], ['home', '🏠 منوی اصلی']]] : [[['admintickets', '🎫 تیکت‌ها'], ['admincontent', '📚 افزودن محتوا']], [['home', '🏠 منوی اصلی']]];
    await send(chatId, owner ? ownerText : basic, keyboard);
  }

  async function handle(chatId, messageText, buttonId, senderId = chatId, eventId = '') {
    const input = text(buttonId || messageText, 6000);
    const lower = input.toLowerCase();
    if (['home', '🏠 منوی اصلی', '/home', '/start', '/start@'].some(x => lower === x || lower.startsWith(x + ' '))) return home(chatId, senderId);
    if (['games', '🎮 بازی‌ها'].includes(input) || lower === '/games') return showList(chatId, 'games');
    if (['packs', '📦 پک‌ها'].includes(input) || lower === '/packs') return showList(chatId, 'packs');
    if (['news', '📰 اخبار'].includes(input) || lower === '/news') return showList(chatId, 'news');
    if (['tutorials', '📚 آموزش‌ها'].includes(input) || lower === '/tutorials') return showList(chatId, 'tutorials');
    if (['search', '🔎 جست‌وجو'].includes(input) || lower === '/search') return send(chatId, 'عبارت را به این شکل بفرست:\n/search نام بازی یا پک', [[['home', '🏠 منوی اصلی']]]);
    if (lower.startsWith('/search ')) return searchContent(chatId, input.slice(8));
    if (['account', '👤 حساب من'].includes(input) || lower === '/account') return showAccount(chatId);
    if (['buy', '🛍 خرید پک'].includes(input) || lower === '/buy') return buyPack(chatId);
    if (lower.startsWith('/buy ')) return buyPack(chatId, input.slice(5), eventId);
    if (['favorites', '☆ علاقه‌مندی‌ها'].includes(input) || lower === '/favorites') return showFavorites(chatId);
    if (lower.startsWith('/favorite ')) return toggleFavorite(chatId, input.slice(10), eventId);
    if (lower.startsWith('/rate game ')) return rateContent(chatId, 'game', input.slice(11));
    if (lower.startsWith('/rate pack ')) return rateContent(chatId, 'pack', input.slice(11));
    if (lower.startsWith('/review ')) return reviewContent(chatId, input.slice(8), eventId);
    if (['orders', '🛒 سفارش‌ها'].includes(input) || lower === '/orders') return showOrders(chatId);
    if (['tickets', '🎫 پشتیبانی'].includes(input) || lower === '/tickets') return showTickets(chatId);
    if (lower.startsWith('/link ')) {
      let privateChat = false;
      try { privateChat = await isPrivateChat(chatId); } catch { /* do not link if chat type cannot be verified */ }
      if (!privateChat) return send(chatId, 'برای حفظ حریم خصوصی، اتصال حساب فقط در گفت‌وگوی خصوصی با ربات انجام می‌شود. در چت خصوصی دوباره تلاش کن.');
      const userCode = text(input.slice(6), 32).toUpperCase();
      if (!/^[A-Z0-9-]{6,32}$/.test(userCode)) return send(chatId, 'کد اتصال معتبر نیست. کد را از پروفایل سایت دریافت کن.');
      let linkResult = 'invalid';
      await db.transaction(async tx => {
        const row = await tx.get('SELECT code_hash,user_id FROM rubika_link_codes WHERE code_hash=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP', [hash(userCode)]);
        if (!row) return;
        const claim = await tx.run('UPDATE rubika_link_codes SET used_at=CURRENT_TIMESTAMP WHERE code_hash=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP', [row.code_hash]);
        const claimed = Number(claim?.affectedRows ?? claim?.rowCount ?? claim?.changes ?? 0);
        if (claimed !== 1) return;
        const exists = await tx.get('SELECT chat_id FROM rubika_bot_links WHERE user_id=? OR chat_id=?', [row.user_id, String(chatId)]);
        if (exists) { linkResult = 'exists'; return; }
        await tx.run('INSERT INTO rubika_bot_links (chat_id,user_id) VALUES (?,?)', [String(chatId), row.user_id]);
        linkResult = 'linked';
      });
      if (linkResult === 'exists') return send(chatId, 'این حساب سایت یا این چت روبیکا از قبل متصل است. ابتدا اتصال قبلی را از سایت/پشتیبانی بررسی کن.');
      if (linkResult !== 'linked') return send(chatId, 'کد اتصال نامعتبر، منقضی یا قبلاً استفاده شده است. از سایت کد تازه بگیر.');
      return showAccount(chatId);
    }
    if (['unlink', 'قطع اتصال حساب'].includes(input)) {
      const linked = await linkedUser(chatId);
      if (linked) await db.run('UPDATE rubika_link_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL', [linked.id]);
      await db.run('DELETE FROM rubika_bot_links WHERE chat_id=?', [String(chatId)]);
      return send(chatId, 'اتصال حساب روبیکا قطع شد.', [[['account', '👤 حساب من'], ['home', '🏠 منوی اصلی']]]);
    }
    if (lower.startsWith('/newticket ')) return newTicket(chatId, input.slice(11), eventId);
    if (lower.startsWith('/ticket ')) return viewTicket(chatId, input.slice(8));
    if (lower.startsWith('/reply ')) return replyTicket(chatId, input.slice(7), eventId);
    if (['admin', '🛡 مدیریت'].includes(input)) return adminMenu(chatId, senderId);
    if (input === 'admincontent') return adminContent(chatId, senderId, '');
    if (lower.startsWith('/adminorderstatus ')) return adminChangeOrderStatus(chatId, senderId, input.slice(18), eventId);
    if (['adminorders', '🛒 سفارش‌ها'].includes(input) || lower === '/adminorders') {
      if (!(await isOwner(chatId, senderId))) return send(chatId, 'این بخش فقط برای مالک سایت فعال است.');
      const rows = await db.all('SELECT id,item_name,amount,status,customer_name,created_at FROM orders ORDER BY created_at DESC LIMIT 10');
      return send(chatId, rows.length ? '🛒 سفارش‌های اخیر\n\n' + rows.map(o => `${escapeText(o.id)} — ${escapeText(o.item_name)}\n${Number(o.amount || 0).toLocaleString('fa-IR')} تومان · ${escapeText(o.status)} · ${escapeText(o.customer_name || '')}`).join('\n\n') : 'سفارشی وجود ندارد.', [[['admintickets', '🎫 تیکت‌ها'], ['home', '🏠 منوی اصلی']]]);
    }
    if (lower.startsWith('/adminticketclose ')) return adminCloseTicket(chatId, senderId, input.slice(17));
    if (['admintickets', '🎫 تیکت‌ها'].includes(input) || lower === '/admintickets') {
      if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
      const rows = await db.all('SELECT id,subject,status,created_at FROM tickets ORDER BY created_at DESC LIMIT 10');
      return send(chatId, rows.length ? '🎫 تیکت‌های اخیر\n\n' + rows.map(t => `${escapeText(t.id)} — ${escapeText(t.subject)}\nوضعیت: ${escapeText(t.status)}`).join('\n\n') : 'تیکتی وجود ندارد.', [[['adminorders', '🛒 سفارش‌ها'], ['home', '🏠 منوی اصلی']]]);
    }
    if (lower === '/adminusers') return adminUsers(chatId, senderId, '');
    if (lower.startsWith('/adminusers ')) return adminUsers(chatId, senderId, input.slice(12));
    if (lower.startsWith('/adminuserstatus ')) return adminUserStatus(chatId, senderId, input.slice(17));
    if (lower === '/admincontent') return adminContent(chatId, senderId, '');
    if (lower.startsWith('/admincontent ')) return adminContent(chatId, senderId, input.slice(14));
    if (lower.startsWith('/admincontentcreate ')) return adminCreateDraft(chatId, senderId, input.slice(19), eventId);
    if (lower.startsWith('/admincontentedit ')) return adminEditContentDraft(chatId, senderId, input.slice(17), eventId);
    if (lower.startsWith('/admincontentpublish ')) return adminPublishDraft(chatId, senderId, input.slice(20), eventId);
    if (lower.startsWith('/admincontentdelete-confirm ')) return confirmContentDeletion(chatId, senderId, input.slice(28), eventId);
    if (lower.startsWith('/admincontentdelete ')) return requestContentDeletion(chatId, senderId, input.slice(20));
    if (lower.startsWith('/adminreply ')) {
      if (!(await isAdmin(chatId, senderId))) return send(chatId, 'دسترسی غیرمجاز.');
      const parts = input.slice(12).split('|');
      const ticketId = text(parts.shift(), 100);
      const reply = text(parts.join('|'), 5000);
      const ticket = await db.get('SELECT id,user_id,status FROM tickets WHERE id=?', [ticketId]);
      if (!ticket || !reply) return send(chatId, 'فرمت: /adminreply کد تیکت | متن پاسخ');
      if (ticket.status === 'closed') return send(chatId, 'این تیکت بسته شده است.');
      const admin = await linkedUser(chatId);
      let duplicateReply = false;
      await db.transaction(async tx => {
        const previous = await priorAction(tx, eventId, 'admin_ticket_reply');
        if (previous) { duplicateReply = true; return; }
        await tx.run('INSERT INTO ticket_messages (id,ticket_id,user_id,is_admin,message) VALUES (?,?,?,?,?)', [crypto.randomUUID(), ticket.id, admin.id, 1, reply]);
        await tx.run("UPDATE tickets SET status='investigating',updated_at=CURRENT_TIMESTAMP WHERE id=?", [ticket.id]);
        await saveAction(tx, eventId, 'admin_ticket_reply', ticket.id, 'admin');
      });
      if (!duplicateReply) {
        const [linked, setting] = await Promise.all([
          db.get('SELECT chat_id FROM rubika_bot_links WHERE user_id=?', [ticket.user_id]),
          db.get('SELECT COALESCE(support_notifications,1) enabled FROM user_settings WHERE user_id=?', [ticket.user_id])
        ]);
        if (linked?.chat_id && (!setting || Number(setting.enabled) !== 0)) await send(linked.chat_id, `💬 پاسخ جدید پشتیبانی برای تیکت ${ticket.id}:\n\n${escapeText(reply)}`, [[['tickets', '🎫 تیکت‌های من'], ['home', '🏠 منوی اصلی']]]).catch(() => {});
      }
      return send(chatId, duplicateReply ? `این پاسخ قبلاً برای تیکت ${ticket.id} ثبت شده است.` : `پاسخ برای تیکت ${ticket.id} ثبت شد.`, [[['admintickets', '🎫 تیکت‌ها'], ['home', '🏠 منوی اصلی']]]);
    }
    if (lower === '/help' || lower === 'help' || lower === 'راهنما') return send(chatId, 'دستورها:\n/start یا /home — منوی اصلی\n/games — بازی‌ها\n/packs — پک‌ها\n/news — اخبار\n/tutorials — آموزش‌ها\n/search عبارت — جست‌وجو\n/account — حساب من\n/buy — فهرست پک‌ها و ثبت سفارش\n/buy شناسه_پک — ثبت سفارش پک\n/orders — سفارش‌ها\n/tickets — تیکت‌ها\n/link کد — اتصال حساب سایت\n/newticket موضوع | توضیح — ثبت تیکت\n/ticket کد — مشاهدهٔ تیکت\n/reply کد | پیام — پاسخ به تیکت\n/favorites — علاقه‌مندی‌ها\n/favorite شناسه — افزودن/حذف علاقه‌مندی\n/rate game شناسه 1-5 — امتیاز بازی\n/rate pack شناسه 1-5 — امتیاز پک\n/review game شناسه | متن — دیدگاه بازی\n/review pack شناسه | متن — دیدگاه پک', [[['home', '🏠 منوی اصلی']]]);
    return send(chatId, 'متوجه پیام نشدم؛ از منوی زیر استفاده کن یا /help را بفرست.', mainRows(await isAdmin(chatId, senderId)));
  }

  app.post('/api/rubika/link-code', requireAuth, async (req, res) => {
    const raw = crypto.randomBytes(8).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
    await db.transaction(async tx => {
      await tx.run('UPDATE rubika_link_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL', [req.user.id]);
      await tx.run('INSERT INTO rubika_link_codes (code_hash,user_id,expires_at) VALUES (?,?,?)', [hash(raw), req.user.id, expiresAt]);
    });
    res.json({ ok: true, code: raw, expires_in_seconds: 600, instruction: '/link ' + raw });
  });

  app.post('/api/rubika/unlink', requireAuth, async (req, res) => {
    await db.run('DELETE FROM rubika_bot_links WHERE user_id=?', [req.user.id]);
    await db.run('UPDATE rubika_link_codes SET used_at=CURRENT_TIMESTAMP WHERE user_id=? AND used_at IS NULL', [req.user.id]);
    res.json({ ok: true });
  });

  app.get('/api/rubika/status', (_req, res) => {
    res.json({ enabled, configured: Boolean(token && webhookSecret && appUrl.startsWith('https://')), webhook_path: enabled ? '/api/rubika/webhook/:secret' : null });
  });

  let queueBusy = false;
  async function processQueue() {
    if (queueBusy || !token) return;
    queueBusy = true;
    try {
      // Recover work abandoned by a crashed worker without requiring an app restart.
      // The cutoff is passed as a parameter so the query works with MySQL and SQLite.
      const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
      // A worker may crash after claiming a job. Count abandoned claims as attempts so a
      // permanently failing job cannot be recycled forever. Five failed claims are terminal.
      await db.run("UPDATE rubika_bot_queue SET attempts=attempts+1, status=CASE WHEN attempts+1>=5 THEN 'failed' ELSE 'pending' END, last_error=CASE WHEN attempts+1>=5 THEN 'Worker stopped repeatedly before finishing this message' ELSE last_error END, message_text=CASE WHEN attempts+1>=5 THEN NULL ELSE message_text END, button_id=CASE WHEN attempts+1>=5 THEN NULL ELSE button_id END, updated_at=CURRENT_TIMESTAMP WHERE status='processing' AND updated_at < ?", [staleCutoff]);
      const jobs = await db.all("SELECT message_id,chat_id,sender_id,message_text,button_id,attempts FROM rubika_bot_queue WHERE status='pending' AND attempts<5 ORDER BY created_at ASC LIMIT 5");
      for (const job of jobs) {
        const claim = await db.run("UPDATE rubika_bot_queue SET status='processing',updated_at=CURRENT_TIMESTAMP WHERE message_id=? AND status='pending'", [job.message_id]);
        const changed = Number(claim?.affectedRows ?? claim?.rowCount ?? claim?.changes ?? 0);
        if (changed !== 1) continue;
        try {
          await handle(String(job.chat_id), job.message_text || '', job.button_id || '', String(job.sender_id), String(job.message_id));
          await db.run("UPDATE rubika_bot_queue SET status='done',message_text=NULL,button_id=NULL,last_error=NULL,processed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE message_id=?", [job.message_id]);
        } catch (error) {
          const attempts = Number(job.attempts || 0) + 1;
          const status = attempts >= 5 ? 'failed' : 'pending';
          await db.run("UPDATE rubika_bot_queue SET status=?,attempts=?,last_error=?,message_text=CASE WHEN ?='failed' THEN NULL ELSE message_text END,button_id=CASE WHEN ?='failed' THEN NULL ELSE button_id END,updated_at=CURRENT_TIMESTAMP WHERE message_id=?", [status, attempts, String(error?.message || error).slice(0, 500), status, status, job.message_id]);
          console.error('Rubika queued update failed:', String(error?.message || error).slice(0, 250));
        }
      }
    } catch (error) {
      console.error('Rubika queue worker failed:', String(error?.message || error).slice(0, 250));
    } finally {
      queueBusy = false;
    }
  }
  const queueTimer = setInterval(() => { void processQueue(); }, 1500);
  queueTimer.unref?.();

  app.post('/api/rubika/webhook/:secret', async (req, res) => {
    const suppliedSecret = Buffer.from(String(req.params.secret));
    const expectedSecret = Buffer.from(webhookSecret);
    if (!enabled || suppliedSecret.length !== expectedSecret.length || !crypto.timingSafeEqual(suppliedSecret, expectedSecret)) return res.status(404).json({ ok: false });
    try {
      const body = req.body || {};
      const update = body.update || body.data?.update || {};
      const root = update && Object.keys(update).length ? update : (body.data || body);
      // Rubika uses inline_message for ReceiveUpdate and update.new_message for inline-message events.
      const msg = body.inline_message || body.message || body.data?.inline_message || body.data?.message ||
        root.new_message || root.inline_message || root.message || {};
      const eventType = String(body.type || body.data?.type || update.type || '');
      const chatId = msg.chat_id || root.chat_id || body.chat_id || msg.chat?.chat_id || msg.chat?.id;
      const senderId = msg.sender_id || root.sender_id || body.sender_id || '';
      const rawMessageId = msg.message_id ?? root.message_id ?? body.message_id;
      const buttonId = msg.aux_data?.button_id || msg.aux_data?.buttonId || root.aux_data?.button_id || '';
      const messageText = msg.text || msg.message || root.text || '';
      // Hash the ID with stable event fields so large numeric IDs and JS number precision cannot collide by themselves.
      const messageId = rawMessageId == null ? '' : hash([String(rawMessageId), String(chatId || ''), String(senderId || ''), String(msg.time || root.time || ''), String(messageText || ''), String(buttonId || '')].join('\u0000'));
      if (eventType && !['ReceiveUpdate', 'ReceiveInlineMessage', 'NewMessage', 'ReceiveQuery'].includes(eventType)) return res.status(200).json({ ok: true, ignored: true });
      if (!chatId || (!messageText && !buttonId) || !senderId || !messageId) return res.status(200).json({ ok: true, ignored: true });
      await db.run("INSERT INTO rubika_bot_queue (message_id,chat_id,sender_id,message_text,button_id,status) VALUES (?,?,?,?,?,'pending') ON CONFLICT(message_id) DO NOTHING", [String(messageId), String(chatId), String(senderId), text(messageText, 6000), text(buttonId, 191)]);
      res.status(200).json({ ok: true, queued: true });
      void processQueue();
    } catch (error) {
      console.error('Rubika webhook enqueue failed:', String(error?.message || error).slice(0, 250));
      if (!res.headersSent) res.status(500).json({ ok: false });
    }
  });

  console.log(`Rubika bot routes loaded (${enabled ? 'configured' : 'waiting for RUBIKA_BOT_TOKEN, RUBIKA_WEBHOOK_SECRET and HTTPS APP_URL'})`);
  return {
    async notifyUser(userId, message) {
      const link = await db.get('SELECT chat_id FROM rubika_bot_links WHERE user_id=?', [String(userId)]);
      if (!link?.chat_id) return false;
      await send(String(link.chat_id), message, [[['orders', '🛒 سفارش‌های من'], ['tickets', '🎫 پشتیبانی'], ['home', '🏠 منوی اصلی']]]);
      return true;
    }
  };
}
