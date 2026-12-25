import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeMysqlSql } from '../mysql-sql.js';
const read=name=>fs.readFileSync(new URL('../'+name,import.meta.url),'utf8');
const db=read('db.js'),checker=read('scripts/check-mysql-schema.mjs'),docs=read('CPANEL_DEPLOYMENT.md'),audit=read('scripts/audit-migration-safety.mjs');

test('MySQL normalizer converts targeted DO NOTHING with and without a conflict target',()=>{
 assert.equal(normalizeMysqlSql('INSERT INTO t(id) VALUES (?) ON CONFLICT(id) DO NOTHING'),'INSERT IGNORE INTO t(id) VALUES (?)');
 assert.equal(normalizeMysqlSql('INSERT INTO t(id) VALUES (?) ON CONFLICT DO NOTHING'),'INSERT IGNORE INTO t(id) VALUES (?)');
});

test('MySQL normalizer converts INSERT SELECT entitlement backfills',()=>{
 const sql="INSERT INTO grants(user_id) SELECT user_id FROM owners WHERE pack_id=? ON CONFLICT DO NOTHING";
 assert.equal(normalizeMysqlSql(sql),"INSERT IGNORE INTO grants(user_id) SELECT user_id FROM owners WHERE pack_id=?");
});

test('MySQL normalizer preserves trailing semicolons for DO NOTHING statements',()=>{
 assert.equal(normalizeMysqlSql('INSERT INTO t(id) VALUES (?) ON CONFLICT(id) DO NOTHING;'),'INSERT IGNORE INTO t(id) VALUES (?);');
});

test('MySQL normalizer translates upsert targets and EXCLUDED column references',()=>{
 assert.equal(normalizeMysqlSql('INSERT INTO t(id,value) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET value=EXCLUDED.value'),'INSERT INTO t(id,value) VALUES (?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)');
});

test('MySQL normalizer leaves unrelated SQL unchanged',()=>{
 const sql='UPDATE users SET status=? WHERE id=?';assert.equal(normalizeMysqlSql(sql),sql);
 assert.equal(normalizeMysqlSql('INSERT IGNORE INTO t(id) VALUES (?)'),'INSERT IGNORE INTO t(id) VALUES (?)');
});

test('db adapter uses one acquired MySQL connection for transaction queries and always releases it',()=>{
 const start=db.indexOf('if(isMysql){',db.indexOf('async transaction(fn)'));
 const end=db.indexOf("if(isPg)",start);const block=db.slice(start,end);
 assert.match(block,/pool\.getConnection\(\)/);assert.match(block,/c\.beginTransaction\(\)/);
 assert.match(block,/c\.query\(normalizeMysqlSql\(s\),p\)/);
 assert.match(block,/await c\.commit\(\)/);assert.match(block,/await c\.rollback\(\)/);assert.match(block,/c\.release\(\)/);
});

test('MySQL runtime imports the independently testable SQL normalizer',()=>{
 assert.match(db,/import \{ normalizeMysqlSql \} from '\.\/mysql-sql\.js'/);
 assert.doesNotMatch(db,/function normalizeMysqlSql\(/);
});

test('MySQL schema checker requires Club reservation and incentive cap columns',()=>{
 for(const column of ['purchase_limit_lock_version','inventory_reserved','participant_limit','participant_count','reward_limit','reward_count','reward_slot_reserved_at','image_id'])assert.ok(checker.includes(`'${column}'`),`missing required column ${column}`);
});

test('MySQL schema checker requires payment, delivery and VIP snapshot columns',()=>{
 for(const column of ['paid_at','delivery_code','delivery_status','delivery_requested_at','delivery_reviewed_at','entitlement_snapshot_json','vip_checkout_key','plan_snapshot_json'])assert.ok(checker.includes(`'${column}'`),`missing required column ${column}`);
});

test('MySQL schema checker verifies critical unique-key column groups',()=>{
 for(const group of ['payment_order_id','item_type','catalog_id','idempotency_key','participation_id','reward_kind','automation_key','pending_key','vip_checkout_key','delivery_code','event_key'])assert.ok(checker.includes(`'${group}'`),`missing unique-key column ${group}`);
 assert.match(checker,/missingUniqueIndexes/);assert.match(checker,/non_unique/);
});

test('cPanel guide lists all migrations 001–039 and no longer describes private delivery as absent',()=>{
 for(let n=1;n<=39;n++)assert.match(docs,new RegExp(`migrations/${String(n).padStart(3,'0')}_`),`missing migration ${n}`);
 assert.doesNotMatch(docs,/private download endpoint[^\n]*not implemented/i);
 assert.match(docs,/api\/games\/:id\/downloads\/:downloadId/);
 assert.match(docs,/api\/tutorials\/:id\/download/);
});

test('migration audit enforces complete cPanel documentation and private-download route accuracy',()=>{
 assert.match(audit,/for \(const name of files\) if \(!cpanel\.includes/);
 assert.match(audit,/private download endpoint/);
});

test('offline release gate emits a boolean pass state rather than a version string',()=>{
 const gate=read('scripts/offline-release-gate.mjs');
 assert.match(gate,/offlineGatePassed:Boolean\(/);
});
