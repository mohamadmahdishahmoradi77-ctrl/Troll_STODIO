import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
const rubika = await readFile(new URL('../rubika-bot.js', import.meta.url), 'utf8');
const telegram = await readFile(new URL('../telegram-bot.js', import.meta.url), 'utf8');

test('direct game/pack access, rating, review and view APIs enforce VIP view permission', () => {
  assert.match(server, /app\.get\('\/api\/games\/:id\/access'.*canAccessContent\(req,'games',g,'view'\)/s);
  assert.match(server, /app\.post\('\/api\/games\/:id\/rating'.*canAccessContent\(req,'games',target,'view'\)/s);
  assert.match(server, /app\.get\('\/api\/games\/:id\/rating'.*canAccessContent\(req,'games',target,'view'\)/s);
  assert.match(server, /app\.post\('\/api\/packs\/:id\/rating'.*canAccessContent\(req,'packs',target,'view'\)/s);
  assert.match(server, /app\.get\('\/api\/packs\/:id\/rating'.*canAccessContent\(req,'packs',target,'view'\)/s);
  assert.match(server, /app\.post\('\/api\/games\/:id\/reviews'.*canAccessContent\(req,'games',target,'view'\)/s);
  assert.match(server, /app\.get\('\/api\/games\/:id\/reviews'.*canAccessContent\(req,'games',target,'view'\)/s);
  assert.match(server, /app\.post\('\/api\/packs\/:id\/reviews'.*canAccessContent\(req,'packs',target,'view'\)/s);
  assert.match(server, /app\.get\('\/api\/packs\/:id\/reviews'.*canAccessContent\(req,'packs',target,'view'\)/s);
});

test('order creation checks the server-side access level of the selected pack', () => {
  assert.match(server, /app\.post\('\/api\/orders'.*SELECT id,name,price,status,access_level FROM packs.*canAccessContent\(req,'packs',item,'view'\)/s);
});

test('filter metadata and bot-facing public lists/search/favorites omit VIP-only items', () => {
  assert.match(server, /SELECT p\.id value,p\.name label FROM packs p WHERE p\.status='published' AND p\.access_level='public'/);
  assert.match(rubika, /FROM games WHERE status='published' AND access_level='public'/);
  assert.match(rubika, /FROM packs WHERE status='published' AND access_level='public'/);
  assert.match(rubika, /g\.access_level='public'/);
  assert.match(telegram, /FROM games WHERE status='published' AND access_level='public'/);
  assert.match(telegram, /FROM packs WHERE status='published' AND access_level='public'/);
});


test('owner content access controls reuse index.html panel/table/button styling and call the owner API', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<h3>Content visibility<\/h3>/);
  assert.match(html, /class=\"panel\"><h3>Content visibility/);
  assert.match(html, /class=\"table-wrap\"><table class=\"table\"><tr><th>Type<\/th>/);
  assert.match(html, /data-gt-content-access-type/);
  assert.match(html, /\/admin\/access\/content\/'\+encodeURIComponent\(type\)/);
  assert.match(html, /gtUser\?\.role!==['\"]owner['\"]/);
});
