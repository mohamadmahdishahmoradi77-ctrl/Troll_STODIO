import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),owner=read('owner.html'),admin=read('admin.html'),db=read('db.js');
const createStart=server.indexOf("app.post('/api/admin/club/store-items',requireOwner");
const editStart=server.indexOf("app.patch('/api/admin/club/store-items/:id',requireOwner");
const orderGetStart=server.indexOf("app.get('/api/admin/club/orders',requireAuth,requireClubOrderAccess");
const orderPatchStart=server.indexOf("app.patch('/api/admin/club/orders/:id',requireAuth,requireClubOrderAccess");
const orderPatchEnd=server.indexOf("app.get('/api/club/leaderboard'",orderPatchStart);
const orderTransitions=server.slice(orderPatchStart,orderPatchEnd);

test('Club Store catalogue is restricted to published real packs and one store entry per pack',()=>{
 const route=server.slice(server.indexOf("app.get('/api/admin/club/store-catalogue'"),server.indexOf("app.get('/api/admin/club/store-items'"));
 assert.match(route,/FROM packs WHERE status='published'/);
 assert.match(db,/UNIQUE\(item_type,catalog_id\)/);
});

test('only owner can create and edit Club Store entries, and new entries begin as drafts',()=>{
 assert.ok(createStart>=0&&editStart>createStart);
 const create=server.slice(createStart,editStart);
 const editEnd=server.indexOf("app.post('/api/club/store/:id/purchase'",editStart);
 const edit=server.slice(editStart,editEnd);
 assert.match(create,/requireOwner/);assert.match(create,/,'draft',/);assert.match(create,/status:'draft'/);
 assert.match(create,/CATALOGUE_ITEM_NOT_PUBLISHED/);
 assert.match(edit,/requireOwner/);assert.match(edit,/UNKNOWN_CLUB_STORE_FIELD/);
 assert.match(edit,/INVALID_CLUB_STORE_ITEM/);
});

test('owner Club Store form supports price, unlimited/finite stock, user limit, delivery and scheduling',()=>{
 for(const id of ['clubStorePack','clubStorePrice','clubStoreInventory','clubStoreLimit','clubStoreDelivery','clubStoreStartsAt','clubStoreEndsAt','clubStoreItemEditorForm','clubEditStatus'])assert.ok(owner.includes(`id="${id}"`),`missing ${id}`);
 assert.match(owner,/inventory:inventory===''\?null:Number\(inventory\)/);
 assert.match(owner,/purchase_limit:limit===''\?null:Number\(limit\)/);
});

test('admin order tab is visible only with one of the three Club order permissions',()=>{
 assert.match(admin,/can\('club:orders:read'\)\|\|can\('club:orders:review'\)\|\|can\('club:orders:deliver'\)/);
 assert.match(server,/\['club:orders:read','club:orders:review','club:orders:deliver'\]/);
});

test('server returns only transitions allowed by the manager permission profile',()=>{
 const getEnd=server.indexOf("app.post('/api/admin/club/store-items'",orderGetStart);
 const route=server.slice(orderGetStart,getEnd);
 assert.match(route,/permissions\.review&&\['preparing','in_delivery'\]/);
 assert.match(route,/permissions\.deliver&&status==='delivered'/);
 assert.match(route,/allowed_transitions/);
});

test('owner-only financial order transitions and compare-and-set protect refunds from duplicate credits',()=>{
 assert.match(orderTransitions,/OWNER_ONLY_CLUB_ORDER_FINANCIAL_ACTION/);
 assert.match(orderTransitions,/UPDATE club_store_orders SET status=\?,updated_at=CURRENT_TIMESTAMP WHERE id=\? AND status=\?/);
 assert.match(orderTransitions,/CLUB_REFUND_LEDGER_CONFLICT/);
 assert.match(orderTransitions,/club-store:\$\{order\.id\}:refund/);
});

test('manual and automatic delivery grant only pack ownership and entitlements, never a public download URL',()=>{
 assert.match(orderTransitions,/INSERT INTO pack_ownership/);
 assert.match(orderTransitions,/grantPackContentEntitlements/);
 assert.doesNotMatch(orderTransitions,/private_url|download_url/);
});

test('owner and admin Club order lists render Blue Badge identity returned by the server',()=>{
 assert.match(server,/api\/admin\/club\/orders[\s\S]*decorateBlueBadgeFlags/);
 assert.match(owner,/ownerIdentityHtml\(o\.username\|\|o\.user_id,o\.blue_badge\)/);
 assert.match(admin,/adminIdentityHtml\(order\.username\|\|order\.user_id,order\.blue_badge\)/);
 assert.match(admin,/function adminIdentityHtml\(name,verified\)/);
});

test('Club order history retains actor, state transition, timestamp and reason fields',()=>{
 assert.match(server,/club_store_order_events e LEFT JOIN users u ON u\.id=e\.actor_user_id/);
 assert.match(owner,/event_history\.map\(ev=>/);
 assert.match(admin,/event_history\.map\(event=>/);
});
