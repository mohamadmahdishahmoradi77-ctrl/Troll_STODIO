import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const server=read('server.js'),db=read('db.js'),club=read('tests/fixtures/club-legacy-stage358.fixture');
const accessStart=server.indexOf('async function canAccessContent');
const accessEnd=server.indexOf('async function filterContentRowsForViewer',accessStart);
const access=server.slice(accessStart,accessEnd);
const clubPurchaseStart=server.indexOf("app.post('/api/club/store/:id/purchase'");
const clubOrderPatchStart=server.indexOf("app.patch('/api/admin/club/orders/:id'",clubPurchaseStart);
const clubPurchaseEnd=server.indexOf("app.get('/api/club/leaderboard'",clubOrderPatchStart);
const clubPurchase=server.slice(clubPurchaseStart,clubOrderPatchStart);
const clubOrderPatch=server.slice(clubOrderPatchStart,clubPurchaseEnd);
const normalOrderStart=server.indexOf("app.post('/api/orders',requireAuth");
const vipOrderStart=server.indexOf("app.post('/api/vip-orders',requireAuth");
const normalOrder=server.slice(normalOrderStart,vipOrderStart);
const callbackStart=server.indexOf("app.get('/api/payments/zarinpal/callback'");
const callbackEnd=server.indexOf("app.post('/api/tickets'",callbackStart);
const callback=server.slice(callbackStart,callbackEnd);

test('pack-restricted tutorials require a real pack entitlement before any VIP check',()=>{
 const gate=access.slice(access.indexOf("if(type==='tutorials'&&row.access_mode==='pack')"));
 assert.match(gate,/if\(!entitled\)return false/);
});

test('VIP plus pack restrictions are cumulative for both view and download actions',()=>{
 const packGate=access.slice(access.indexOf("if(type==='tutorials'&&row.access_mode==='pack')"));
 assert.match(packGate,/if\(row\.access_level==='vip'\)return viewerVipAllows\(context,type,row\.id,action\)/);
 assert.match(access,/return viewerVipAllows\(context,type,row\.id,action\)/);
 assert.match(server,/canAccessContent\(req,'tutorials',tutorial,'download'\)/);
});

test('pack-only tutorial users cannot inherit VIP content access through the pack branch',()=>{
 const gate=access.slice(access.indexOf("if(type==='tutorials'&&row.access_mode==='pack')"),access.indexOf("if(row.access_level!=='vip')return true"));
 assert.ok(gate.indexOf('if(!entitled)return false')<gate.indexOf("if(row.access_level==='vip')return viewerVipAllows"));
 assert.ok(gate.indexOf("if(row.access_level==='vip')return viewerVipAllows")<gate.indexOf('return true'));
});

test('Club Store automatic delivery grants ownership and entitlements in the same purchase transaction',()=>{
 assert.match(clubPurchase,/await db\.transaction\(async tx=>\{/);
 assert.match(clubPurchase,/INSERT INTO pack_ownership/);
 assert.match(clubPurchase,/grantPackContentEntitlements\(tx,req\.user\.id,item\.catalog_id,id\)/);
 assert.ok(clubPurchase.indexOf('INSERT INTO pack_ownership')<clubPurchase.indexOf('grantPackContentEntitlements'));
});

test('Club Store manual delivery grants ownership and entitlements only on delivered transition',()=>{
 const delivery=clubOrderPatch;
 assert.match(delivery,/if\(next==='delivered'\)/);
 assert.match(delivery,/grantPackContentEntitlements\(tx,order\.user_id,order\.catalog_id,order\.id\)/);
});

test('regular free pack orders grant ownership and entitlements atomically',()=>{
 const free=normalOrder.slice(normalOrder.indexOf('if(amount===0)'),normalOrder.indexOf("const pending=await db.get",normalOrder.indexOf('if(amount===0)')));
 assert.match(free,/await db\.transaction\(async tx=>\{/);
 assert.match(free,/INSERT INTO pack_ownership/);
 assert.match(free,/grantPackContentEntitlements\(tx,req\.user\.id,item\.id,id\)/);
});

test('regular paid pack callback grants ownership and entitlements only after the pending-to-paid transition',()=>{
 const paid=callback.slice(callback.indexOf('const transition = await db.transaction'),callback.indexOf("} else if (changed === 1 && order.item_type === 'vip'"));
 assert.match(paid,/status='paid'.*status='pending'/);
 assert.match(paid,/changed === 1 && order\.item_type === 'pack'/);
 assert.match(paid,/grantPackContentEntitlements\(tx,order\.user_id,order\.item_id,order\.id\)/);
});

test('Club refunds remove only entitlements and ownership linked to the refunded order',()=>{
 const refund=clubOrderPatch;
 assert.match(refund,/DELETE FROM pack_content_entitlements WHERE payment_order_id=\?/);
 assert.match(refund,/DELETE FROM pack_ownership WHERE payment_order_id=\?/);
});

test('entitlement keys preserve independent access from multiple packs',()=>{
 assert.match(db,/PRIMARY KEY\(user_id,content_type,content_id,source_pack_id\)/);
 assert.match(server,/source_pack_id,payment_order_id,granted_at/);
});

test('private download routes require authorization and never return the stored private URL',()=>{
 const start=server.indexOf("app.get('/api/games/:id/downloads/:downloadId',requireAuth");
 const end=server.indexOf("app.get('/api/tutorials/:id/download',requireAuth",start);
 const route=server.slice(start,end);
 assert.match(route,/canDownloadGameForUser\(req\.user,game,req\)/);
 assert.match(route,/streamPrivateDownload\(file\.private_url,req,res\)/);
 assert.doesNotMatch(route,/res\.json\([^)]*private_url/);
 assert.match(server,/delete out\.private_url/);
});

test('private download URL parser rejects non-HTTPS and local/private destinations',()=>{
 const helper=read('private-download.js');
 assert.match(helper,/url\.protocol !== 'https:'/);
 assert.match(helper,/localhost/);
 assert.match(helper,/PRIVATE_DOWNLOAD_HOST/);
 assert.match(helper,/redirects > 3/);
});
