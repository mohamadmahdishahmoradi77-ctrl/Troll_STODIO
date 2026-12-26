import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=p=>fs.readFileSync(new URL(p,import.meta.url),'utf8');
const server=read('../server.js'),db=read('../db.js'),owner=read('../owner.html');
const migration=read('../migrations/033_club_store_item_scheduling.sql');

test('Club Store creation accepts and validates an optional availability window',()=>{
 const start=server.indexOf("app.post('/api/admin/club/store-items',requireOwner");
 const end=server.indexOf("app.patch('/api/admin/club/store-items/:id'",start);
 const route=server.slice(start,end);
 assert.match(route,/parseOptionalIsoDate\(req\.body\?\.starts_at/);
 assert.match(route,/parseOptionalIsoDate\(req\.body\?\.ends_at/);
 assert.match(route,/new Date\(endsAt\)<=new Date\(startsAt\)/);
 assert.match(route,/starts_at,ends_at,status,created_by/);
});

test('Owner can edit price, inventory, purchase limit, delivery, availability dates and status',()=>{
 const start=server.indexOf("app.patch('/api/admin/club/store-items/:id',requireOwner");
 const end=server.indexOf("app.post('/api/club/store/:id/purchase'",start);
 const route=server.slice(start,end);
 for(const field of ['coin_price','inventory','purchase_limit','delivery_mode','starts_at','ends_at','status'])assert.ok(route.includes(`'${field}'`),`missing editable field ${field}`);
 assert.match(route,/NO_CLUB_STORE_FIELDS_TO_UPDATE/);
 assert.match(route,/UNKNOWN_CLUB_STORE_FIELD/);
 assert.match(route,/UPDATE club_store_items SET coin_price=\?,inventory=\?,purchase_limit=\?,delivery_mode=\?,starts_at=\?,ends_at=\?,status=/);
 assert.match(route,/requireOwner/);
});

test('Scheduled items are hidden from the public list and direct purchases outside their window',()=>{
 const publicRoute=server.slice(server.indexOf("app.get('/api/club/store',requireAuth"),server.indexOf("app.get('/api/admin/club/levels'"));
 const purchaseStart=server.indexOf("app.post('/api/club/store/:id/purchase'");
 const purchaseEnd=server.indexOf("app.patch('/api/admin/club/orders/:id'",purchaseStart);
 const purchaseRoute=server.slice(purchaseStart,purchaseEnd);
 for(const route of [publicRoute,purchaseRoute]){
  assert.match(route,/starts_at IS NULL OR s\.starts_at<=CURRENT_TIMESTAMP/);
  assert.match(route,/ends_at IS NULL OR s\.ends_at>=CURRENT_TIMESTAMP/);
 }
});

test('Runtime schemas and migration add both schedule columns for existing and fresh databases',()=>{
 assert.match(db,/club_store_items \([\s\S]*?starts_at TIMESTAMP NULL, ends_at TIMESTAMP NULL/);
 assert.match(db,/ALTER TABLE club_store_items ADD COLUMN starts_at TIMESTAMP NULL/);
 assert.match(db,/ALTER TABLE club_store_items ADD COLUMN ends_at TIMESTAMP NULL/);
 assert.match(db,/ALTER TABLE club_store_items ADD COLUMN starts_at TEXT NULL/);
 assert.match(db,/ALTER TABLE club_store_items ADD COLUMN ends_at TEXT NULL/);
 assert.match(migration,/information_schema\.COLUMNS/);
 assert.match(migration,/COLUMN_NAME='starts_at'/);
 assert.match(migration,/COLUMN_NAME='ends_at'/);
});

test('Owner console exposes a real edit form and scheduling fields for existing store items',()=>{
 for(const id of ['clubStoreItemEditorPanel','clubStoreItemEditorForm','clubEditPrice','clubEditInventory','clubEditLimit','clubEditDelivery','clubEditStartsAt','clubEditEndsAt','clubEditStatus'])assert.ok(owner.includes(`id="${id}"`),`missing ${id}`);
 assert.match(owner,/data-edit-club-item/);
 assert.match(owner,/method:'PATCH'/);
 assert.match(owner,/storeDateIso\('clubEditStartsAt'\)/);
 assert.match(owner,/storeDateIso\('clubEditEndsAt'\)/);
});

test('editing a Club Store item does not rewrite previously placed order snapshots',()=>{
 const start=server.indexOf("app.patch('/api/admin/club/store-items/:id',requireOwner");
 const end=server.indexOf("app.post('/api/club/store/:id/purchase'",start);
 const route=server.slice(start,end);
 assert.doesNotMatch(route,/UPDATE club_store_orders/);
 assert.doesNotMatch(route,/UPDATE club_coin_ledger/);
});
