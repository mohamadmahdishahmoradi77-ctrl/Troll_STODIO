import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const envExample = fs.readFileSync(new URL('../.env.example', import.meta.url), 'utf8');

test('all four pack-delivery contacts are configured with the confirmed handles', () => {
  assert.match(server, /telegram1:\{name:process\.env\.DELIVERY_TELEGRAM_1_NAME\|\|'@Jinx_xe',url:process\.env\.DELIVERY_TELEGRAM_1_URL\|\|'https:\/\/t\.me\/Jinx_xe'\}/);
  assert.match(server, /telegram2:\{name:process\.env\.DELIVERY_TELEGRAM_2_NAME\|\|'@Thanos_XX',url:process\.env\.DELIVERY_TELEGRAM_2_URL\|\|'https:\/\/t\.me\/Thanos_XX'\}/);
  assert.match(server, /rubika1:\{name:process\.env\.DELIVERY_RUBIKA_1_NAME\|\|'@ZYRON_X',url:process\.env\.DELIVERY_RUBIKA_1_URL\|\|'https:\/\/rubika\.ir\/ZYRON_X'\}/);
  assert.match(server, /process\.env\.DELIVERY_RUBIKA_2_NAME\|\|'@VEXOR_XXX'/);
  assert.match(server, /process\.env\.DELIVERY_RUBIKA_2_URL\|\|'https:\/\/rubika\.ir\/VEXOR_XXX'/);
});

test('example environment explicitly configures the confirmed second Rubika contact', () => {
  assert.match(envExample, /^DELIVERY_RUBIKA_2_NAME=@VEXOR_XXX$/m);
  assert.match(envExample, /^DELIVERY_RUBIKA_2_URL=https:\/\/rubika\.ir\/VEXOR_XXX$/m);
});

test('official delivery contacts remain readable, while delivery requests require an authenticated paid order', () => {
  assert.match(server, /app\.get\('\/api\/delivery\/contacts',\s*async\s*\(_req,res\)=>res\.json\(deliveryContacts\(\)\)\)/);
  assert.match(server, /app\.post\('\/api\/orders\/:id\/delivery-request',\s*requireAuth/);
  assert.match(server, /if\(!\['paid','completed'\]\.includes\(order\.status\)\)return send\(res,409,'ORDER_NOT_PAID'\)/);
});
