import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('runtime schema defines durable ownership and many-to-many content relationships', () => {
  const db = read('db.js');
  assert.match(db, /CREATE TABLE IF NOT EXISTS pack_ownership/i);
  assert.match(db, /PRIMARY KEY\(user_id,pack_id\)/i);
  assert.match(db, /UNIQUE\(payment_order_id\)/i);
  assert.match(db, /CREATE TABLE IF NOT EXISTS tutorial_packs/i);
  assert.match(db, /CREATE TABLE IF NOT EXISTS game_downloads/i);
  assert.match(db, /INSERT IGNORE INTO pack_ownership[\s\S]*status IN \('paid','completed'\)/i);
});

test('verified payment and permanent ownership are committed in one idempotent transaction', () => {
  const server = read('server.js');
  assert.match(server, /const transition = await db\.transaction\(async tx =>/);
  assert.match(server, /UPDATE orders SET status='paid'[\s\S]*status='pending'/);
  assert.match(server, /INSERT INTO pack_ownership \(user_id,pack_id,payment_order_id,purchased_at\)[\s\S]*ON CONFLICT DO NOTHING/);
});

test('public game download API keeps stored URLs private and streams only after authorization', () => {
  const server = read('server.js');
  assert.match(server, /SELECT id,label FROM game_downloads WHERE game_id=\? AND status='active'/);
  assert.match(server, /SELECT private_url FROM game_downloads WHERE id=\? AND game_id=\? AND status='active'/);
  assert.match(server, /canDownloadGameForUser\(req\.user,game,req\)/);
  assert.match(server, /return streamPrivateDownload\(file\.private_url,req,res\)/);
  assert.doesNotMatch(server, /return res\.redirect\(302,target\.href\)/);
});

test('tutorials can be linked to multiple existing packs and restricted tutorials require ownership', () => {
  const server = read('server.js');
  assert.match(server, /access_mode==='pack'/);
  assert.match(server, /JOIN pack_ownership po ON po\.pack_id=tp\.pack_id WHERE tp\.tutorial_id=\? AND po\.user_id=\?/);
  assert.match(server, /INSERT INTO tutorial_packs \(pack_id,tutorial_id\) VALUES \(\?,\?\) ON CONFLICT DO NOTHING/);
  assert.match(server, /PACK_REQUIRED_FOR_RESTRICTED_TUTORIAL/);
});

test('game membership is no longer removed from other packs when another pack is selected', () => {
  const server = read('server.js');
  assert.doesNotMatch(server, /DELETE FROM pack_games WHERE game_id=\?\]\);await tx\.run\('INSERT INTO pack_games/);
  assert.match(server, /Preserve existing many-to-many memberships/);
});

test('deleted packs are archived so ownership records and account history retain pack metadata', () => {
  const server = read('server.js');
  assert.match(server, /UPDATE packs SET status='deleted',updated_at=CURRENT_TIMESTAMP WHERE id=\?/);
  assert.match(server, /api\/profile\/packs\/purchased/);
});
