import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const server = read('server.js');
const db = read('db.js');
const migration = read('migrations/026_vip_purchase_orders.sql');
const orderServices = read('order-services.js');
const account = read('account.html');

const callbackStart = server.indexOf("app.get('/api/payments/zarinpal/callback'");
const callbackEnd = server.indexOf("app.post('/api/tickets'", callbackStart);
const callback = server.slice(callbackStart, callbackEnd);
const vipCheckoutStart = server.indexOf("app.post('/api/vip-orders'");
const vipCheckoutEnd = server.indexOf('// ---------------- ZarinPal payments ----------------', vipCheckoutStart);
const vipCheckout = server.slice(vipCheckoutStart, vipCheckoutEnd);
const expiryStart = server.indexOf('async function expireAccessGrantsOnce');
const expiryEnd = server.indexOf('async function validateVipPermissions', expiryStart);
const expiry = server.slice(expiryStart, expiryEnd);
const ownerGrantStart = server.indexOf("app.post('/api/admin/access/vip-grants',requireAdmin");
const ownerGrantEnd = server.indexOf("app.post('/api/admin/access/vip-grants/:id/revoke'", ownerGrantStart);
const ownerGrant = server.slice(ownerGrantStart, ownerGrantEnd);
const revokeStart = ownerGrantEnd;
const revokeEnd = server.indexOf("app.post('/api/admin/access/blue-badge", revokeStart);
const revoke = server.slice(revokeStart, revokeEnd);

test('VIP checkout snapshots server-owned plan terms and does not trust client price or permissions', () => {
  assert.match(vipCheckout, /FROM vip_plans WHERE id=\? AND status='active'/);
  assert.match(vipCheckout, /price_amount/);
  assert.match(vipCheckout, /permissions_json/);
  assert.match(vipCheckout, /entitlement_snapshot_json/);
  assert.doesNotMatch(vipCheckout, /req\.body\?\.amount/);
  assert.match(vipCheckout, /snapshot_version:1/);
});

test('VIP renewal is queued after the latest still-valid grant expiry', () => {
  assert.match(vipCheckout, /valid=active\.filter\(g=>!g\.expires_at\|\|Date\.parse\(g\.expires_at\)>now\)/);
  assert.match(vipCheckout, /Math\.max\(\.\.\.futureEnds\)/);
  assert.match(vipCheckout, /VIP_PLAN_ALREADY_ACTIVE_PERMANENT/);
});

test('free VIP activation creates order, grant and notification in one transaction', () => {
  assert.match(vipCheckout, /await db\.transaction\(async tx=>\{/);
  assert.match(vipCheckout, /'completed','free'/);
  assert.match(vipCheckout, /'free','active'/);
  assert.match(vipCheckout, /queueNotification\(tx/);
});

test('paid VIP grant is issued only after gateway verification and the winning pending-to-paid transition', () => {
  const verifyAt = callback.indexOf('await verifyPayment({authority, amount:Number(order.amount)})');
  const transitionAt = callback.indexOf("UPDATE orders SET status='paid'");
  const grantAt = callback.indexOf('INSERT INTO vip_grants');
  assert.ok(verifyAt >= 0 && transitionAt > verifyAt && grantAt > transitionAt);
  assert.match(callback, /changed === 1 && order\.item_type === 'vip'/);
  assert.match(callback, /purchase_order_id,source,status,starts_at,expires_at,permissions_json,issued_by,plan_snapshot_json/);
  assert.match(callback, /'purchase','active'/);
});

test('VIP grant uniqueness is enforced per purchase order in runtime schemas and migration', () => {
  assert.match(db, /CREATE UNIQUE INDEX uq_vip_grant_purchase_order ON vip_grants\(purchase_order_id\)/);
  assert.match(db, /CREATE UNIQUE INDEX IF NOT EXISTS uq_vip_grant_purchase_order ON vip_grants\(purchase_order_id\)/);
  assert.match(migration, /CREATE UNIQUE INDEX uq_vip_grant_purchase_order ON vip_grants\(purchase_order_id\)/);
});

test('VIP expiry is compare-and-set, transactional and synchronized to reward history', () => {
  assert.match(expiry, /UPDATE \$\{table\} SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE id=\? AND status='active' AND revoked_at IS NULL/);
  assert.match(expiry, /await db\.transaction\(async tx=>\{/);
  assert.match(expiry, /syncIncentiveLedgerGrantStatus\(tx,rewardKind,row\.id,'expired'/);
  assert.match(expiry, /eventKey:`vip:expiry:\$\{row\.id\}`/);
});

test('VIP expiry releases a free checkout key only for its linked free order', () => {
  assert.match(expiry, /row\.purchase_order_id/);
  assert.match(expiry, /UPDATE orders SET vip_checkout_key=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND gateway=\\'free\\'/);
});

test('owner grant validates active account, permission scope and duration, then stores a snapshot', () => {
  assert.match(ownerGrant, /user\.status!=='active'/);
  assert.match(ownerGrant, /validateVipPermissions\(rawPermissions\)/);
  assert.match(ownerGrant, /duration>3650/);
  assert.match(ownerGrant, /plan_snapshot_json/);
  assert.match(ownerGrant, /await db\.transaction\(async tx=>\{/);
});

test('VIP revoke is guarded against duplicate transitions and updates reward lifecycle', () => {
  assert.match(revoke, /status='revoked'.*WHERE id=\? AND status='active' AND revoked_at IS NULL/);
  assert.match(revoke, /syncIncentiveLedgerGrantStatus\(tx,'vip',id,'revoked'/);
  assert.match(revoke, /queueNotification\(tx/);
});

test('user VIP history exposes grant snapshots and lifecycle without internal checkout secrets', () => {
  const routeStart = server.indexOf("app.get('/api/profile/vip-grants',requireAuth");
  const routeEnd = server.indexOf("app.get('/api/profile/access/check'", routeStart);
  const route = server.slice(routeStart, routeEnd);
  assert.match(route, /purchase_order_id/);
  assert.match(route, /plan_snapshot_json/);
  assert.match(route, /ORDER BY g\.created_at DESC LIMIT 100/);
  assert.doesNotMatch(route, /vip_checkout_key|entitlement_snapshot_json/);
  assert.match(account, /Your VIP access and renewal history/);
});

test('payment initialization only accepts the authenticated owner of a pending VIP order', () => {
  assert.match(orderServices, /SELECT \* FROM orders WHERE id=\? AND user_id=\? AND item_type IN \('pack','vip'\)/);
  assert.match(orderServices, /status='pending' AND authority IS NULL/);
  assert.match(orderServices, /PAYMENT_GATEWAY_NOT_CONFIGURED/);
});
