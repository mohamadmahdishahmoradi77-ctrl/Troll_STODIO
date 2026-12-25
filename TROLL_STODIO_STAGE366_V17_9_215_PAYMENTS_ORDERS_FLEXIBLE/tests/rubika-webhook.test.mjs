import assert from 'node:assert/strict';

process.env.RUBIKA_BOT_TOKEN = 'test-token';
process.env.RUBIKA_WEBHOOK_SECRET = 'test-secret';
process.env.APP_URL = 'https://example.test';
process.env.RUBIKA_ADMIN_IDS = 'u-admin';

const outbound = [];
const sqlCalls = [];
let chatType = 'User';
const queue = new Map();
const orderInserts = [];
const ticketInserts = [];
const ticketMessages = [];
const actions = new Map();
let linkedChat = null;
let failBuySendOnce = false;
let failTicketSendOnce = false;
let failReplySendOnce = false;
globalThis.fetch = async (url, options) => {
  const body = JSON.parse(options.body);
  outbound.push({ url, body });
  if (failBuySendOnce && url.endsWith('/sendMessage') && body.chat_id === 'chat-buy' && body.text.includes('لینک پرداخت رسمی')) { failBuySendOnce = false; throw new Error('simulated transient send failure'); }
  if (failTicketSendOnce && url.endsWith('/sendMessage') && body.chat_id === 'chat-ticket' && body.text.includes('تیکت ثبت شد')) { failTicketSendOnce = false; throw new Error('simulated ticket confirmation failure'); }
  if (failReplySendOnce && url.endsWith('/sendMessage') && body.chat_id === 'chat-ticket' && body.text.includes('پیام به تیکت')) { failReplySendOnce = false; throw new Error('simulated ticket reply confirmation failure'); }
  if (url.endsWith('/getChat')) return { ok: true, status: 200, json: async () => ({ status: 'OK', chat: { chat_type: chatType } }) };
  return { ok: true, status: 200, json: async () => ({ status: 'OK' }) };
};

const routes = new Map();
const app = {
  post: (path, handler) => routes.set(`POST ${path}`, handler),
  get: (path, handler) => routes.set(`GET ${path}`, handler)
};
const db = {
  run: async (sql, params = []) => {
    sqlCalls.push({ sql, params });
    if (sql.includes('INSERT INTO orders')) { orderInserts.push({ sql, params }); return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('INSERT INTO tickets')) { ticketInserts.push({ sql, params }); return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('INSERT INTO ticket_messages')) { ticketMessages.push({ sql, params }); return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('INSERT INTO rubika_bot_actions')) { if (actions.has(params[0])) return { changes: 0, affectedRows: 0, rowCount: 0 }; actions.set(params[0], { message_id: params[0], action_type: params[1], result_id: params[2], result_value: params[3] }); return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('INSERT INTO rubika_bot_delete_confirmations')) { deleteConfirmations.set(params[0], { token_hash: params[0], chat_id: params[1], sender_id: params[2], content_type: params[3], content_id: params[4], expires_at: params[5], used_at: null }); return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('INSERT INTO rubika_bot_queue')) {
      const [message_id, chat_id, sender_id, message_text, button_id] = params;
      if (queue.has(message_id)) return { changes: 0, affectedRows: 0, rowCount: 0 };
      queue.set(message_id, { message_id, chat_id, sender_id, message_text, button_id, status: 'pending', attempts: 0 });
      return { changes: 1, affectedRows: 1, rowCount: 1 };
    }
    if (sql.includes("SET status='processing'")) {
      const job = queue.get(params[0]);
      if (!job || job.status !== 'pending') return { changes: 0, affectedRows: 0, rowCount: 0 };
      job.status = 'processing'; return { changes: 1, affectedRows: 1, rowCount: 1 };
    }
    if (sql.includes("SET status='done'")) { const job = queue.get(params[0]); if (job) job.status = 'done'; return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    if (sql.includes('SET status=?,attempts=?')) { const job = queue.get(params[5]); if (job) { job.status = params[0]; job.attempts = params[1]; } return { changes: 1, affectedRows: 1, rowCount: 1 }; }
    return { changes: 1, affectedRows: 1, rowCount: 1 };
  },
  get: async (sql, params = []) => {
    if (sql.includes('FROM rubika_bot_links') && sql.includes('JOIN users') && String(params[0]) === linkedChat) return { id: linkedChat === 'admin-chat' ? 'user-admin' : 'user-linked', username: linkedChat === 'admin-chat' ? 'admin-user' : 'tester', email: 'tester@example.test', role: linkedChat === 'admin-chat' ? 'admin' : 'user', status: 'active' };
    if (sql.includes('SELECT chat_id FROM rubika_bot_links WHERE user_id=?') && String(params[0]) === 'user-linked') return { chat_id: 'chat-linked' };
    if (sql.includes('FROM rubika_bot_actions')) return actions.get(String(params[0])) || null;
    if (sql.includes('FROM rubika_bot_delete_confirmations')) { const c = deleteConfirmations.get(String(params[0])); if (c && c.chat_id === String(params[1]) && c.sender_id === String(params[2]) && c.used_at === null) return { content_type: c.content_type, content_id: c.content_id, ...c }; return null; }
    if (sql.includes('SELECT id,name,title FROM packs WHERE id=?')) return { id: String(params[0]), name: 'پک آزمایشی', title: null, status: 'draft' };
    if (sql.includes('SELECT id,item_name,amount FROM orders WHERE id=? AND user_id=?')) return { id: String(params[0]), item_name: 'پک آزمایشی', amount: 199000 };
    if (sql.includes('FROM packs') && sql.includes('status=\'published\'') && String(params[0]) === 'pack-1') return { id: 'pack-1', name: 'پک آزمایشی', price: 199000, status: 'published' };
    if (sql.includes('SELECT id,status FROM tickets WHERE id=? AND user_id=?')) return { id: 'GT-ABCD1234', status: 'investigating' };
    return null;
  },
  all: async (sql) => sql.includes('FROM rubika_bot_queue') ? [...queue.values()].filter(j => j.status === 'pending').slice(0, 5) : (sql.includes("u.role='admin'") || sql.includes("u.role IN ('admin','owner')")) ? [{ chat_id: 'admin-chat' }] : sql.includes('FROM orders WHERE user_id=?') ? [{ id: 'order-view', item_name: 'پک تست', amount: 199000, status: 'paid', delivery_code: 'GT-ABCD1234', delivery_status: 'approved', created_at: '2026-10-11' }] : sql.includes('FROM users WHERE username LIKE') ? [{ id: 'u-search', username: 'tester-found', role: 'user', status: 'active', created_at: '2026-10-10' }] : sql.includes('FROM games ORDER BY created_at DESC') ? [{ id: 'game-1', title: 'بازی آزمایشی', status: 'published' }] : [] ,
  transaction: async fn => fn(db)
};
const { setupRubikaBot } = await import('../rubika-bot.js');
const draftCalls = [];
const editCalls = [];
const publishCalls = [];
const userStatusCalls = [];
const deleteCalls = [];
const closeCalls = [];
const orderStatusCalls = [];
const deleteConfirmations = new Map();
const botControls = await setupRubikaBot(app, { db, requireAuth: (_req, _res, next) => next(), updateAdminUser: async (admin, id, changes) => { userStatusCalls.push({ admin, id, changes }); return { status: 200, body: { ok: true } }; }, deleteContentForAdmin: async (admin, kind, id, options) => { deleteCalls.push({ admin, kind, id, options }); return { status: 200, body: { ok: true, id, title: 'پک آزمایشی', deleted: true } }; }, closeAdminTicket: async (admin, id) => { closeCalls.push({ admin, id }); return { status: 200, body: { ok: true, status: 'closed', id } }; }, updateAdminOrderStatus: async (admin, id, status, options) => { orderStatusCalls.push({ admin, id, status, options }); return { status: 200, body: { ok: true, id, status } }; }, startPaymentForUser: async (_user, orderId) => ({ status: 200, body: { order_id: orderId, payment_url: 'https://pay.example.test/start?id=123&track=abc' } }), createDraftContentForAdmin: async (admin, kind, payload, eventId) => { draftCalls.push({ admin, kind, payload, eventId }); return { status: 201, body: { id: 'P-DRAFT-1', title: payload.name, status: 'draft' } }; }, updateContentDraftForAdmin: async (admin, kind, id, payload, eventId) => { editCalls.push({ admin, kind, id, payload, eventId }); return { status: 200, body: { id, title: 'پک ویرایش‌شده', status: 'draft' } }; }, publishDraftContentForAdmin: async (admin, kind, id, eventId) => { publishCalls.push({ admin, kind, id, eventId }); return { status: 200, body: { id, title: 'پک آزمایشی', status: 'published' } }; } });
const startupRecovery = sqlCalls.find(x => x.sql.includes("WHERE status='processing'"));
assert.ok(startupRecovery, 'startup recovery query is registered');
assert.match(startupRecovery.sql, /updated_at\s*<\s*\?/i, 'startup recovery only reclaims stale processing jobs');
assert.equal(startupRecovery.params.length, 1, 'startup recovery cutoff is parameterized');
const webhook = routes.get('POST /api/rubika/webhook/:secret');
assert.ok(webhook, 'webhook route is registered');

async function deliver(body, secret = 'test-secret') {
  let statusCode = 0;
  const response = { headersSent: false, status(code) { statusCode = code; return this; }, json() { this.headersSent = true; return this; } };
  await webhook({ params: { secret }, body }, response);
  await new Promise(resolve => setTimeout(resolve, 15));
  return statusCode;
}

assert.equal(await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-one', sender_id: 'user-one', message_id: 'msg-1', text: '/start', aux_data: {} } }), 200);
assert.ok(outbound.some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-one'), 'ReceiveUpdate payload is handled');
const beforeFavorites = outbound.length;
assert.equal(await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-fav', sender_id: 'user-fav', message_id: 'msg-fav', text: '/favorites', aux_data: {} } }), 200);
assert.ok(outbound.slice(beforeFavorites).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-fav' && x.body.text.includes('حساب')), 'documented /favorites command alias is handled');
const beforeGames = outbound.length;
assert.equal(await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-games', sender_id: 'user-games', message_id: 'msg-games', text: '/games', aux_data: {} } }), 200);
assert.ok(outbound.slice(beforeGames).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-games' && x.body.text.includes('بازی‌های جدید')), '/games command alias is handled');
const beforeOrders = outbound.length;
assert.equal(await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-orders', sender_id: 'user-orders', message_id: 'msg-orders', text: '/orders', aux_data: {} } }), 200);
assert.ok(outbound.slice(beforeOrders).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-orders' && x.body.text.includes('حساب')), '/orders command alias is handled safely for unlinked users');
const beforeInline = outbound.length;
assert.equal(await deliver({ update: { type: 'NewMessage', chat_id: 'chat-two', new_message: { chat_id: 'chat-two', sender_id: 'user-two', message_id: 'msg-2', text: '/start', aux_data: {} } } }), 200);
assert.ok(outbound.length > beforeInline, 'nested update.new_message payload is handled');
const beforeDuplicate = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-one', sender_id: 'user-one', message_id: 'msg-1', text: '/start', aux_data: {} } });
assert.equal(outbound.length, beforeDuplicate, 'duplicate message IDs are not processed twice');

const beforeBadSecret = outbound.length;
assert.equal(await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-x', sender_id: 'user-x', message_id: 'msg-x', text: '/start' } }, 'wrong-secret'), 404);
assert.equal(outbound.length, beforeBadSecret, 'invalid webhook secret is not processed');

chatType = 'Group';
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'group-one', sender_id: 'user-three', message_id: 'msg-3', text: '/link ABCDEF1234567890', aux_data: {} } });
assert.ok(outbound.some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'group-one' && x.body.text.includes('گفت‌وگوی خصوصی')), 'account linking is refused in groups');

linkedChat = 'chat-buy';
const beforeBuy = outbound.length;
failBuySendOnce = true;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-buy', sender_id: 'user-buy', message_id: 'msg-buy', text: '/buy pack-1', aux_data: {} } });
await new Promise(resolve => setTimeout(resolve, 1750));
assert.equal(orderInserts.length, 1, 'buy command creates exactly one pending order even when sending the first reply fails and the queue retries');
assert.equal(orderInserts[0].params[1], 'user-linked', 'order is owned by the linked website account');
assert.equal(orderInserts[0].params[7], 199000, 'order amount comes from the published pack record');
assert.ok(outbound.slice(beforeBuy).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-buy' && x.body.text.includes('سفارش ثبت شد')), 'buy command confirms the pending order');
assert.ok(outbound.slice(beforeBuy).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-buy' && x.body.text.includes('https://pay.example.test/start?id=123&track=abc')), 'buy command sends a valid HTTPS payment URL without corrupting query separators');

linkedChat = 'chat-ticket';
const beforeTicket = outbound.length;
failTicketSendOnce = true;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-ticket', sender_id: 'user-ticket', message_id: 'msg-ticket', text: '/newticket مشکل ورود | وارد حسابم نمی‌شوم', aux_data: {} } });
await new Promise(resolve => setTimeout(resolve, 1750));
assert.equal(ticketInserts.length, 1, 'new ticket is persisted only once even when its confirmation send fails and the queue retries');
assert.ok(outbound.slice(beforeTicket).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('مشکل ورود')), 'linked active admins receive a new-ticket notification');
const beforeReply = outbound.length;
failReplySendOnce = true;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-ticket', sender_id: 'user-ticket', message_id: 'msg-ticket-reply', text: '/reply GT-ABCD1234 | اطلاعات تکمیلی', aux_data: {} } });
await new Promise(resolve => setTimeout(resolve, 1750));
assert.equal(ticketMessages.length, 1, 'ticket reply is persisted only once even when its confirmation send fails and the queue retries');
assert.ok(outbound.slice(beforeReply).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('پیام جدید کاربر')), 'linked active admins receive a ticket-reply notification');
const beforePaymentNotice = outbound.length;
assert.equal(await botControls.notifyUser('user-linked', 'پرداخت موفق'), true, 'linked user can receive payment notice');
assert.ok(outbound.slice(beforePaymentNotice).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-linked' && x.body.text === 'پرداخت موفق'), 'payment notice reaches linked Rubika chat');
linkedChat = 'chat-orders-view';
const beforeOrderView = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-orders-view', sender_id: 'user-orders-view', message_id: 'msg-orders-view', text: '/orders', aux_data: {} } });
assert.ok(outbound.slice(beforeOrderView).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'chat-orders-view' && x.body.text.includes('وضعیت تحویل: approved') && x.body.text.includes('GT-ABCD1234')), 'order list includes delivery status and code');

linkedChat = 'admin-chat';
const beforeAdminUsers = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-users', text: '/adminusers test', aux_data: {} } });
assert.ok(outbound.slice(beforeAdminUsers).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('فقط برای مالک')), 'admin cannot search/manage users');
const beforeAdminContent = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-content', text: '/admincontent games', aux_data: {} } });
assert.ok(outbound.slice(beforeAdminContent).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('بازی آزمایشی')), 'allowlisted linked site admin can list content read-only');
const beforeDraft = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-draft', text: '/admincontentcreate packs | {\"name\":\"پک پیش‌نویس\",\"price\":1000}', aux_data: {} } });
assert.equal(draftCalls.length, 1, 'authorized admin command calls the draft-content service');
assert.equal(draftCalls[0].kind, 'packs');
assert.equal(draftCalls[0].payload.price, 1000);
assert.ok(outbound.slice(beforeDraft).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('پیش‌نویس ساخته شد')), 'admin receives draft ID and publish command');
const beforeEdit = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-edit', text: '/admincontentedit packs P-DRAFT-1 | {\"price\":2000}', aux_data: {} } });
assert.equal(editCalls.length, 0, 'admin cannot edit existing content');
assert.ok(outbound.slice(beforeEdit).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('فقط برای مالک')), 'admin receives owner-only denial for editing');
const beforePublish = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-publish', text: '/admincontentpublish packs P-DRAFT-1', aux_data: {} } });
assert.equal(publishCalls.length, 1, 'authorized admin command calls the publish service');
assert.ok(outbound.slice(beforePublish).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('محتوا منتشر شد')), 'admin receives publish confirmation');
const beforeStatus = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-user-status', text: '/adminuserstatus user-target blocked', aux_data: {} } });
assert.equal(userStatusCalls.length, 0, 'admin cannot change user status');
assert.ok(outbound.slice(beforeStatus).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('فقط برای مالک')), 'admin receives owner-only denial for user management');
const beforeCloseTicket = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-close-ticket', text: '/adminticketclose GT-ABCD1234', aux_data: {} } });
assert.equal(closeCalls.length, 1, 'allowlisted linked admin can close a ticket through shared service');
assert.equal(closeCalls[0].id, 'GT-ABCD1234');
assert.ok(outbound.slice(beforeCloseTicket).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('بسته شد')), 'admin receives ticket close confirmation');
const beforeOrderStatus = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-order-status', text: '/adminorderstatus order-1 completed', aux_data: {} } });
assert.equal(orderStatusCalls.length, 0, 'admin cannot change order status');
assert.ok(outbound.slice(beforeOrderStatus).some(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('فقط برای مالک')), 'admin receives owner-only denial for order management');
const beforePaidStatus = orderStatusCalls.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-admin-order-paid', text: '/adminorderstatus order-1 paid', aux_data: {} } });
assert.equal(orderStatusCalls.length, beforePaidStatus, 'bot cannot manually mark an order as paid');
linkedChat = 'chat-ticket';
const beforeUnauthorizedStatus = userStatusCalls.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'chat-ticket', sender_id: 'user-ticket', message_id: 'msg-user-block-attempt', text: '/adminuserstatus user-target blocked', aux_data: {} } });
assert.equal(userStatusCalls.length, beforeUnauthorizedStatus, 'non-admin sender cannot call the user-status service');
linkedChat = 'admin-chat';
const beforeDeleteRequest = outbound.length;
await deliver({ type: 'ReceiveUpdate', inline_message: { chat_id: 'admin-chat', sender_id: 'u-admin', message_id: 'msg-delete-request', text: '/admincontentdelete packs P-DRAFT-1', aux_data: {} } });
const deletePrompt = outbound.slice(beforeDeleteRequest).find(x => x.url.endsWith('/sendMessage') && x.body.chat_id === 'admin-chat' && x.body.text.includes('/admincontentdelete-confirm '));
assert.equal(deletePrompt, undefined, 'admin cannot initiate content deletion');
assert.equal(deleteCalls.length, 0, 'admin cannot delete content');
console.log('Rubika webhook tests passed: events, queue recovery, idempotent mutations, payment handoff, ticket notifications, content creation, and owner-only management controls.');
