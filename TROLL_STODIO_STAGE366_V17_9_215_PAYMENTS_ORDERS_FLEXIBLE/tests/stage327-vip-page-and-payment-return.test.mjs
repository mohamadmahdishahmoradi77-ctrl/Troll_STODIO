import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const index=read('index.html'),vip=read('vip.html'),account=read('account.html'),server=read('server.js');

test('payment callback success and failure redirects have a matching storefront result handler',()=>{
 assert.match(server,/payment=success&order=/);
 assert.match(server,/payment=failed&reason=/);
 assert.match(index,/new URLSearchParams\(window\.location\.search\)/);
 assert.match(index,/state!=='success'&&state!=='failed'/);
 assert.match(index,/Payment confirmed/);
 assert.match(index,/Payment not completed/);
});

test('payment return notice uses textContent for callback values and links to real order history',()=>{
 const start=index.indexOf('Show the server-verified payment result');
 const end=index.indexOf("fetch('/api/analytics/event'",start);
 const handler=index.slice(start,end);
 assert.match(handler,/reference\.textContent='Order reference: '\+orderId/);
 assert.doesNotMatch(handler,/reference\.innerHTML/);
 assert.match(handler,/link\.href='\/account\.html#orders'/);
 assert.match(handler,/history\.replaceState\(null,'',window\.location\.pathname\+window\.location\.hash\)/);
});

test('standalone VIP page reports API failures and offers a working retry control',()=>{
 assert.match(vip,/VIP plans are temporarily unavailable/);
 assert.match(vip,/id="retryVipPlans"/);
 assert.match(vip,/addEventListener\('click',loadVipPlans/);
 assert.match(vip,/credentials:'same-origin'/);
});

test('standalone VIP plan cards use server data and route to the existing purchase flow',()=>{
 assert.match(vip,/fetch\('\/api\/vip-plans'/);
 assert.match(vip,/Array\.isArray\(rows\)/);
 assert.match(vip,/href="\/index\.html#vip"/);
 assert.match(index,/gtApi\('\/vip-orders'/);
 assert.match(index,/gtApi\('\/orders\/'.*'\/pay'/);
});

test('VIP account history remains connected to the dedicated account area',()=>{
 assert.match(server,/app\.get\('\/api\/profile\/vip-grants',requireAuth/);
 assert.match(account,/gtApi\('\/profile\/vip-grants'\)/);
 assert.match(account,/Your VIP access and renewal history/);
});

test('Club incentive-plan deep link resolves to a real index page route',()=>{
 assert.match(read('tests/fixtures/club-legacy-stage358.fixture'),/href="\/#incentive-plans"/);
 assert.match(index,/document\.getElementById\('page-' \+ initialRoute\)/);
 assert.match(index,/id="page-incentive-plans"/);
});
