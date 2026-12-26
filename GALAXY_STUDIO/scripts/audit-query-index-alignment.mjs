import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const server = await readFile(path.join(root, 'server.js'), 'utf8');
const migrationsDir = path.join(root, 'migrations');
const migrationFiles = (await readdir(migrationsDir)).filter(name => /^\d+.*\.sql$/i.test(name)).sort();
const migrations = (await Promise.all(migrationFiles.map(name => readFile(path.join(migrationsDir, name), 'utf8')))).join('\n');
const checks = [
  { name: 'orders user history pagination', query: /SELECT id,user_id,item_type,item_id,item_name,amount,status,gateway,ref_id,paid_at,approved_at,created_at,updated_at,delivery_status,delivery_code,delivery_channel,delivery_requested_at,delivery_reviewed_at FROM orders WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/, index: /(?:idx_orders_user_created ON orders\(user_id,created_at\)|CREATE INDEX idx_orders_user_created ON orders\(user_id,created_at\))/, candidate: 'orders(user_id, created_at)' },
  { name: 'user ticket history pagination', query: /SELECT \* FROM tickets WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/, index: /(?:idx_tickets_user_created ON tickets\(user_id,created_at\)|CREATE INDEX idx_tickets_user_created ON tickets\(user_id,created_at\))/, candidate: 'tickets(user_id, created_at)' },
  { name: 'user review history pagination', query: /SELECT \* FROM reviews WHERE user_id=\? ORDER BY created_at DESC LIMIT \? OFFSET \?/, index: /(?:idx_reviews_user_created ON reviews\(user_id,created_at\)|CREATE INDEX idx_reviews_user_created ON reviews\(user_id,created_at\))/, candidate: 'reviews(user_id, created_at)' },
  { name: 'pack checkout lookup', query: /user_id=\? AND item_type='pack' AND item_id=\? AND status='pending' ORDER BY created_at DESC LIMIT 1/, index: /idx_orders_pack_checkout ON orders\(user_id,item_type,item_id,status,created_at\)/, candidate: null },
  { name: 'favorite history', query: /JOIN favorites f ON f\.game_id=g\.id WHERE f\.user_id=\? ORDER BY f\.created_at DESC/, index: /idx_favorites_user_created ON favorites\(user_id,created_at\)/, candidate: null },
];
const results = checks.map(item => ({
  name: item.name,
  queryFound: item.query.test(server),
  indexFound: item.index.test(migrations),
  indexCandidate: item.candidate,
  status: !item.query.test(server) ? 'QUERY_PATTERN_NOT_FOUND' : item.index.test(migrations) ? (item.candidate ? 'INDEX_PRESENT_EXPLAIN_REQUIRED' : 'INDEX_PRESENT_EXPLAIN_REQUIRED') : item.candidate ? 'INDEX_CANDIDATE_NEEDS_EXPLAIN' : 'EXPECTED_INDEX_NOT_FOUND'
}));
const missingQuery = results.filter(x => !x.queryFound);
console.log(JSON.stringify({ ok: missingQuery.length === 0, mode: 'static-audit-no-live-explain', migrationFiles: migrationFiles.length, results }, null, 2));
if (missingQuery.length) process.exitCode = 1;
