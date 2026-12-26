import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
const owner=fs.readFileSync(new URL('../owner.html',import.meta.url),'utf8');
const start=server.indexOf("app.patch('/api/admin/club/orders/:id',requireAuth,requireClubOrderAccess");
const end=server.indexOf("app.get('/api/club/leaderboard'",start);
const route=server.slice(start,end);

test('Club Store order transitions use an explicit forward-only state matrix',()=>{
 assert.match(server,/CLUB_STORE_ORDER_TRANSITIONS=Object\.freeze\(\{pending:\['preparing','in_delivery','delivered','rejected','cancelled','refunded'\],preparing:\['in_delivery','delivered','rejected','cancelled','refunded'\],in_delivery:\['delivered','rejected','cancelled','refunded'\],delivered:\['refunded'\],rejected:\[\],cancelled:\[\],refunded:\[\]\}\)/);
 assert.match(route,/CLUB_STORE_ORDER_TRANSITIONS\[order\.status\]\|\|\[\]/);
 assert.match(route,/if\(order\.status===next\)return \{existing:true\}/);
});

test('order status compare-and-swap happens before ownership, refund, inventory and event side effects',()=>{
 const claim=route.indexOf("UPDATE club_store_orders SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status=?");
 assert.ok(claim>=0,'missing conditional status claim');
 for(const effect of ['INSERT INTO pack_ownership','INSERT INTO club_coin_ledger','DELETE FROM pack_ownership','UPDATE club_store_items SET inventory=inventory+1','INSERT INTO club_store_order_events']){
  const index=route.indexOf(effect);
  assert.ok(index>claim,`${effect} must happen after the successful status claim`);
 }
 assert.match(route,/if\(!Number\(changed\?\.affectedRows\?\?changed\?\.changes\?\?changed\?\.rowCount\?\?0\)\)return \{conflict:true\}/);
});

test('only the first concurrent refund can proceed to the idempotent credit and stock restoration',()=>{
 assert.match(route,/club-store:\$\{order\.id\}:refund/);
 assert.match(route,/CLUB_REFUND_WALLET_CREDIT_FAILED/);
 assert.match(route,/CLUB_REFUND_LEDGER_CONFLICT/);
 assert.match(route,/if\(!Number\(inserted\?\.affectedRows\?\?inserted\?\.changes\?\?inserted\?\.rowCount\?\?0\)\)throw new Error/);
 assert.match(route,/WHERE id=\? AND status=\?/);
});

test('owner order API and UI expose only the transitions valid for the current order state',()=>{
 const apiStart=server.indexOf("app.get('/api/admin/club/orders',requireAuth,requireClubOrderAccess");
 const apiEnd=server.indexOf("app.post('/api/admin/club/store-items'",apiStart);
 const api=server.slice(apiStart,apiEnd);
 assert.match(api,/allowed_transitions:\(CLUB_STORE_ORDER_TRANSITIONS\[order\.status\]\|\|\[\]\)\.filter/);
 assert.match(owner,/o\.allowed_transitions\|\|\[\]/);
 assert.match(owner,/locked\?'disabled'/);
});
