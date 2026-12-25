import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('fixtures/club-legacy-stage358.fixture',import.meta.url),'utf8');
test('Club purchase failures use English user-facing messages',()=>{
 assert.match(html,/purchaseErrorMessage=code=>/);
 for(const code of ['CLUB_ITEM_OUT_OF_STOCK','INSUFFICIENT_GT_COINS','CLUB_PURCHASE_LIMIT_REACHED','PACK_ALREADY_OWNED','CLUB_ITEM_NOT_AVAILABLE','IDEMPOTENCY_KEY_CONFLICT','CLUB_PURCHASE_CONFLICT']) assert.ok(html.includes(`'${code}':`),`missing localized message for ${code}`);
 assert.match(html,/purchaseErrorMessage\(d\.error\)/);
});
test('unknown Club purchase errors do not expose raw server codes',()=>{
 assert.match(html,/\|\|'Purchase failed\. Please try again\.'/);
});
