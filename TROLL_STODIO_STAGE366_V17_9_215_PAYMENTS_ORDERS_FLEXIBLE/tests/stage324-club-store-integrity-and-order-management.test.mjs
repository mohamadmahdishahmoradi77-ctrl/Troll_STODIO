import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../db.js',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const admin=fs.readFileSync(new URL('../admin.html',import.meta.url),'utf8');
const club=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
const migration=fs.readFileSync(new URL('../migrations/037_club_store_purchase_reservations.sql',import.meta.url),'utf8');
const purchaseStart=server.indexOf("app.post('/api/club/store/:id/purchase'");
const purchaseEnd=server.indexOf("app.patch('/api/admin/club/orders/:id'",purchaseStart);
const purchase=server.slice(purchaseStart,purchaseEnd);
const refundStart=server.indexOf("app.patch('/api/admin/club/orders/:id'");
const refundEnd=server.indexOf("app.get('/api/club/leaderboard'",refundStart);
const transition=server.slice(refundStart,refundEnd);

test('per-user purchase limit is checked atomically while locking the item row',()=>{
 assert.match(purchase,/UPDATE club_store_items SET purchase_limit_lock_version=purchase_limit_lock_version\+1/);
 assert.match(purchase,/SELECT COUNT\(\*\) FROM club_store_orders o WHERE o\.user_id=\? AND o\.item_id=club_store_items\.id/);
 assert.match(purchase,/o\.status NOT IN \('cancelled','rejected','refunded'\)/);
 assert.match(purchase,/CLUB_PURCHASE_LIMIT_REACHED/);
 assert.doesNotMatch(purchase,/const bought=await tx\.get\('SELECT COUNT\(\*\) count FROM club_store_orders/);
});

test('concurrent retries re-check the idempotency key after the item lock before returning a purchase-limit error',()=>{
 const lock=purchase.indexOf('purchase_limit_lock_version=purchase_limit_lock_version+1');
 const raced=purchase.indexOf('const racedPrior=await tx.get',lock);
 const limitError=purchase.indexOf('CLUB_PURCHASE_LIMIT_REACHED',raced);
 assert.ok(lock>=0&&raced>lock&&limitError>raced);
 assert.match(purchase,/racedPrior\)return String\(racedPrior\.user_id\)===String\(req\.user\.id\)/);
});

test('purchase re-reads current item price and delivery settings after acquiring the item lock',()=>{
 const lock=purchase.indexOf('purchase_limit_lock_version=purchase_limit_lock_version+1');
 const reread=purchase.indexOf('SELECT s.*,p.name item_name',lock);
 const debit=purchase.indexOf('UPDATE club_coin_wallets SET balance=balance-?',reread);
 assert.ok(lock>=0&&reread>lock&&debit>reread);
 assert.match(purchase,/Number\(item\.coin_price\)/);
 assert.match(purchase,/item\.delivery_mode==='automatic'/);
});

test('new orders record whether a finite inventory unit was reserved',()=>{
 assert.match(purchase,/inventoryReserved=item\.inventory===null\?0:1/);
 assert.match(purchase,/idempotency_key,inventory_reserved\) VALUES/);
});

test('refund must credit the wallet and insert its idempotent ledger row or roll back the order transition',()=>{
 const credit=transition.indexOf("const credit=await tx.run(\'UPDATE club_coin_wallets SET balance=balance+?");
 const ledger=transition.indexOf("const inserted=await tx.run(\'INSERT INTO club_coin_ledger",credit);
 assert.ok(credit>=0&&ledger>credit);
 assert.match(transition,/CLUB_REFUND_WALLET_CREDIT_FAILED/);
 assert.match(transition,/CLUB_REFUND_LEDGER_CONFLICT/);
});

test('automatic and manual delivery verify the unique pack ownership insert before granting entitlements',()=>{
 assert.match(purchase,/const ownership=await tx\.run\('INSERT INTO pack_ownership/);
 assert.match(purchase,/if\(!Number\(ownership\?\.affectedRows\?\?ownership\?\.changes\?\?ownership\?\.rowCount\?\?0\)\)throw new Error\('PACK_ALREADY_OWNED'\)/);
 assert.match(transition,/const existingOwnership=await tx\.get\('SELECT payment_order_id FROM pack_ownership/);
 assert.match(transition,/throw new Error\('PACK_ALREADY_OWNED'\)/);
});

test('refund restores inventory only for reserved orders or legacy rows with unknown reservation state',()=>{
 assert.match(transition,/order\.inventory_reserved===null\|\|order\.inventory_reserved===undefined\|\|Number\(order\.inventory_reserved\)===1/);
 assert.match(transition,/SET inventory=inventory\+1 WHERE id=\? AND inventory IS NOT NULL/);
});

test('account deletion restores undelivered finite stock before removing the user orders',()=>{
 const start=server.indexOf("app.delete('/api/auth/account'");
 const end=server.indexOf("app.post('/api/auth/forgot'",start);
 const route=server.slice(start,end);
 const restore=route.indexOf('UPDATE club_store_items SET inventory=inventory+');
 const remove=route.indexOf('DELETE FROM club_store_orders WHERE user_id=?');
 assert.ok(restore>=0&&remove>restore);
 assert.match(route,/o\.status IN \('pending','preparing','in_delivery'\)/);
 assert.match(route,/o\.inventory_reserved=1 OR o\.inventory_reserved IS NULL/);
});

test('idempotency-key collision returns the original order after the losing transaction rolls back',()=>{
 assert.match(purchase,/duplicate\|unique\|ER_DUP_ENTRY/);
 assert.match(purchase,/SELECT id,user_id,item_id,status,coin_price,item_name_snapshot FROM club_store_orders WHERE idempotency_key=\?/);
 assert.match(purchase,/IDEMPOTENCY_KEY_CONFLICT/);
});

test('admin and user order APIs return full order event history with actor names',()=>{
 assert.match(server,/app\.get\('\/api\/admin\/club\/orders',requireAuth,requireClubOrderAccess/);
 assert.match(server,/app\.get\('\/api\/club\/orders',requireAuth,async\(req,res\)=>\{/);
 assert.match(server,/FROM club_store_order_events e LEFT JOIN users u ON u\.id=e\.actor_user_id/);
 assert.match(server,/event_history:eventMap\.get\(order\.id\)\|\|\[\]/);
 assert.match(server,/event_history:map\.get\(order\.id\)\|\|\[\]/);
});

test('owner and user Club pages display order transition history',()=>{
 assert.match(owner,/Full history/);
 assert.match(owner,/o\.event_history\?\.length/);
 assert.match(club,/Order history \(/);
 assert.match(club,/x\.event_history\?\.length/);
});

test('Club order managers have independent read, review and delivery permissions',()=>{
 assert.match(server,/club:orders:read/);
 assert.match(server,/club:orders:review/);
 assert.match(server,/club:orders:deliver/);
 assert.match(server,/async function requireClubOrderAccess/);
 assert.match(server,/next==='delivered'\?'club:orders:deliver':\['preparing','in_delivery'\]\.includes\(next\)\?'club:orders:review':null/);
 assert.match(server,/OWNER_ONLY_CLUB_ORDER_FINANCIAL_ACTION/);
 assert.match(server,/const allowed=new Set\(\[[^\]]*'club:orders:read','club:orders:review','club:orders:deliver'/);
});

test('admins can only see server-authorized order transitions; refund/reject/cancel stay owner-only',()=>{
 assert.match(server,/filter\(status=>req\.user\.role==='owner'\|\|\(permissions\.review&&\['preparing','in_delivery'\]\.includes\(status\)\)\|\|\(permissions\.deliver&&status==='delivered'\)\)/);
 assert.match(transition,/if\(!permission\)return send\(res,403,'OWNER_ONLY_CLUB_ORDER_FINANCIAL_ACTION'\)/);
});

test('store pricing, inventory and financial order actions remain owner-only',()=>{
 assert.match(server,/app\.post\('\/api\/admin\/club\/store-items',requireOwner/);
 assert.match(server,/app\.patch\('\/api\/admin\/club\/store-items\/:id',requireOwner/);
 assert.match(transition,/OWNER_ONLY_CLUB_ORDER_FINANCIAL_ACTION/);
 assert.match(transition,/next==='delivered'\?'club:orders:deliver'/);
});

test('admin workspace exposes the order manager only to order-capable admins',()=>{
 assert.match(admin,/data-admin-tab="clubOrders"/);
 assert.match(admin,/can\('club:orders:read'\)\|\|can\('club:orders:review'\)\|\|can\('club:orders:deliver'\)/);
 assert.match(admin,/async function renderClubOrders/);
 assert.match(admin,/data-save-club-order/);
 assert.match(admin,/data-current=/);
 assert.match(admin,/button\.disabled=select\.value===select\.dataset\.current/);
 assert.match(owner,/club:orders:read','club:orders:review','club:orders:deliver/);
 assert.match(admin,/permissions=new Set\(\[[^\]]*'club:orders:read','club:orders:review','club:orders:deliver'/);
});

test('runtime schemas and migration 037 add both reservation fields across supported databases',()=>{
 assert.match(db,/purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0/);
 assert.match(db,/inventory_reserved INTEGER NULL/);
 assert.match(db,/ALTER TABLE club_store_items ADD COLUMN purchase_limit_lock_version BIGINT NOT NULL DEFAULT 0/);
 assert.match(db,/ALTER TABLE club_store_orders ADD COLUMN inventory_reserved TINYINT NULL/);
 assert.match(migration,/COLUMN_NAME='purchase_limit_lock_version'/);
 assert.match(migration,/COLUMN_NAME='inventory_reserved'/);
});
