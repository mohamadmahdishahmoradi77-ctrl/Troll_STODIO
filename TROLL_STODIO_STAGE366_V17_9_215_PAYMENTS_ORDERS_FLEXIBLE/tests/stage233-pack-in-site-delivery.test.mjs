import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const account = await readFile(new URL('../account.html', import.meta.url), 'utf8');

test('pack ownership endpoint reports purchase metadata without legacy external-delivery fields', () => {
  const start = server.indexOf("app.get('/api/profile/packs/:packId/delivery-order'");
  const end = server.indexOf("app.get('/api/profile/tickets'", start);
  assert.ok(start >= 0 && end > start, 'pack purchase metadata endpoint exists');
  const route = server.slice(start, end);
  assert.match(route, /purchased_at:row\.paid_at\|\|row\.approved_at\|\|row\.created_at/);
  assert.doesNotMatch(route, /delivery_code|delivery_channel|delivery_status/);
});

test('storefront and account pack panels point users to in-site ownership and purchase history', () => {
  for (const html of [index, account]) {
    assert.match(html, /Access: available from your purchased packs/);
    assert.match(html, /View purchase history/);
    assert.doesNotMatch(html, /Delivery code:|Delivery status:/);
  }
});
