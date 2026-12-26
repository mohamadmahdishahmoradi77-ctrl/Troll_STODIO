import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');

test('new pack delivery requests cannot redirect users to external chat channels',()=>{
 const server=read('server.js');
 assert.match(server,/app\.post\('\/api\/orders\/:id\/delivery-request'[\s\S]*?IN_SITE_PACK_ACCESS_ONLY/);
 assert.match(server,/app\.post\('\/api\/orders\/:id\/delivery-channel'[\s\S]*?IN_SITE_PACK_ACCESS_ONLY/);
});

test('owner cannot manually mark a pack order paid without a verified gateway reference',()=>{
 const server=read('server.js');
 assert.match(server,/PAYMENT_REQUIRES_GATEWAY_VERIFICATION/);
 assert.match(server,/order\.gateway==='zarinpal'&&String\(order\.ref_id\|\|''\)\.trim\(\)/);
});

test('pack management supports explicit disabled state but does not expose archived state for manual selection',()=>{
 const server=read('server.js'),admin=read('admin.html');
 assert.match(server,/type==='packs'\?\['draft','published','disabled'\]/);
 assert.match(admin,/value="disabled"[\s\S]*?Disabled/);
});

test('pack checkout handler is installed after async pack contents load and starts verified gateway flow',()=>{
 for(const file of ['index.html','account.html']){
  const html=read(file);
  assert.match(html,/openGame=async function\(item,type='game'\)\{await previousOpenGame\(item,type\)/);
  assert.match(html,/\/orders\/\'\+encodeURIComponent\(order\.id\)\+\'\/pay/);
 }
});

test('paid pack orders route users to purchased packs rather than external delivery contacts',()=>{
 for(const file of ['index.html','account.html']){
  const html=read(file);
  assert.match(html,/data-gt-open-purchased-packs/);
  assert.doesNotMatch(html,/if\(paid&&pack\)actions\.push\('<button class="btn small" data-gt-request-delivery/);
 }
});
