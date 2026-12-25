import { startZarinpalPayment } from '../order-services.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const server = read('server.js');
const db = read('db.js');
const migration = read('migrations/026_vip_purchase_orders.sql');
const orderServices = read('order-services.js');
const index = read('index.html');

const vipOrderStart = server.indexOf("app.post('/api/vip-orders'");
const vipOrderEnd = server.indexOf('// ---------------- ZarinPal payments ----------------', vipOrderStart);
assert.ok(vipOrderStart >= 0 && vipOrderEnd > vipOrderStart);
const vipOrderRoute = server.slice(vipOrderStart, vipOrderEnd);
const callbackStart = server.indexOf("app.get('/api/payments/zarinpal/callback'");
const callbackEnd = server.indexOf("app.get('/api/", callbackStart + 20);
const callback = server.slice(callbackStart, callbackEnd);

test('VIP checkout derives price and permissions from an active server-side plan', () => {
  assert.match(vipOrderRoute, /SELECT id,name,description,default_duration_days,price_amount,permissions_json,version,reward_request_mode,reward_issuance_mode FROM vip_plans WHERE id=\? AND status='active'/);
  assert.match(vipOrderRoute, /validateVipPermissions\(rawPermissions\)/);
  assert.match(vipOrderRoute, /item_type='vip'/);
  assert.match(vipOrderRoute, /entitlement_snapshot_json/);
  assert.doesNotMatch(vipOrderRoute, /req\.body\?\.amount/);
});

test('free VIP activation and paid VIP checkout preserve an order snapshot and distinguish grant sources', () => {
  assert.match(vipOrderRoute, /amount===0/);
  assert.match(vipOrderRoute, /'free','active'/);
  assert.match(vipOrderRoute, /source,status/);
  assert.match(callback, /'purchase','active'/);
  assert.match(vipOrderRoute, /VIP_PLAN_ALREADY_ACTIVE_PERMANENT/);
  assert.match(vipOrderRoute, /vip_checkout_key/);
  assert.match(vipOrderRoute, /renewal:futureEnds\.length>0/);
});

test('payment service permits only owned pack or VIP orders and uses a type-appropriate description', () => {
  assert.match(orderServices, /item_type IN \('pack','vip'\)/);
  assert.match(orderServices, /order\.item_type === 'vip' \? `خرید\/تمدید VIP/);
});

test('verified VIP callback grants only after the pending order transition, in the same transaction', () => {
  const transition = callback.indexOf("UPDATE orders SET status='paid'");
  const grant = callback.indexOf('INSERT INTO vip_grants');
  assert.ok(transition >= 0 && grant > transition);
  assert.match(callback, /changed === 1 && order\.item_type === 'vip'/);
  assert.match(callback, /purchase_order_id,source,status,starts_at,expires_at,permissions_json,issued_by/);
  assert.match(callback, /'purchase','active'/);
  assert.match(callback, /vipPurchaseSnapshot/);
});

test('VIP grant issuance is idempotent per order and admin cannot mark a VIP order paid manually', () => {
  assert.match(db, /purchase_order_id VARCHAR\(191\) NULL/);
  assert.match(db, /uq_vip_grant_purchase_order/);
  assert.match(db, /uq_vip_pending_checkout/);
  assert.match(server, /\['pack','vip'\]\.includes\(order\.item_type\).*PAYMENT_REQUIRES_GATEWAY_VERIFICATION/);
});

test('migration adds the VIP order snapshot, unique purchase link and 64-bit order amount', () => {
  assert.match(migration, /entitlement_snapshot_json TEXT NULL/);
  assert.match(migration, /purchase_order_id VARCHAR\(191\) NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX uq_vip_grant_purchase_order/);
  assert.match(migration, /MODIFY amount BIGINT/);
  assert.match(migration, /vip_checkout_key VARCHAR\(400\) NULL/);
  assert.match(migration, /CREATE UNIQUE INDEX uq_vip_pending_checkout/);
});

test('storefront VIP cards expose a purchase action wired to the server checkout', () => {
  assert.match(index, /data-gt-vip-purchase=/);
  assert.match(index, /gtApi\('\/vip-orders'/);
  assert.match(index, /gtApi\('\/orders\/'.*'\/pay'/);
});


test('callback and cancellation release the unique pending VIP checkout key', () => {
  assert.match(callback, /status='cancelled',vip_checkout_key=NULL/);
  assert.match(callback, /status='paid',vip_checkout_key=NULL/);
  assert.match(server, /vip_checkout_key=CASE WHEN \?='pending' THEN vip_checkout_key ELSE NULL END/);
});


test('VIP order can enter ZarinPal payment using its server-stored amount', async () => {
  process.env.ZARINPAL_MERCHANT_ID = 'stage278-test-merchant';
  process.env.APP_URL = 'https://gametroll.example.test';
  const order = {id:'vip-order-stage278',user_id:'user-stage278',item_type:'vip',item_name:'VIP Gold',amount:250000,status:'pending',gateway:null,authority:null,updated_at:new Date().toISOString()};
  const calls=[];
  const db={
    async get(sql,params=[]){calls.push({kind:'get',sql,params});return sql.includes('SELECT * FROM orders')?order:null;},
    async run(sql,params=[]){calls.push({kind:'run',sql,params});return {affectedRows:1,changes:1,rowCount:1};}
  };
  let sent;
  const result=await startZarinpalPayment({db,user:{id:order.user_id,email:'buyer@example.test'},orderId:order.id,requestPayment:async payload=>{sent=payload;return {authority:'vip-authority-stage278',gatewayUrl:'https://gateway.example.test/vip-authority-stage278'};},getPaymentGatewayUrl:authority=>'https://gateway.example.test/'+authority,paymentErrorCode:()=>null,activePaymentLocks:new Set()});
  assert.equal(result.status,200);
  assert.equal(sent.amount,250000);
  assert.match(sent.description,/VIP Gold/);
  assert.equal(sent.callbackUrl,'https://gametroll.example.test/api/payments/zarinpal/callback');
  assert.ok(calls.some(x=>x.kind==='get'&&x.sql.includes("item_type IN ('pack','vip')")));
});

test('account receives VIP grant source, status, renewal dates and linked purchase order history', () => {
  assert.match(server, /app\.get\('\/api\/profile\/vip-grants',requireAuth/);
  assert.match(server, /g\.purchase_order_id,g\.source,g\.status,g\.starts_at,g\.expires_at/);
  const account = read('account.html');
  assert.match(account, /gtApi\('\/profile\/vip-grants'\)/);
  assert.match(account, /Your VIP access and renewal history/);
  assert.match(account, /v\.purchase_order_id/);
});

test('user order history does not expose internal VIP checkout keys or entitlement snapshots', () => {
  const route = server.slice(server.indexOf("app.get('/api/profile/orders'"), server.indexOf('async function userOwnsPack'));
  assert.match(route, /SELECT id,user_id,item_type,item_id,item_name,amount,status,gateway,ref_id/);
  assert.doesNotMatch(route, /SELECT \* FROM orders/);
  assert.doesNotMatch(route, /vip_checkout_key|entitlement_snapshot_json/);
});
