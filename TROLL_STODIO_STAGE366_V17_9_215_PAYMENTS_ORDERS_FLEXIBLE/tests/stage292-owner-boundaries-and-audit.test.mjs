import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import { readFile } from './helpers/legacy-page-test.mjs';

const [server, owner, admin, db] = await Promise.all([
  readFile(new URL('../server.js', import.meta.url), 'utf8'),
  readFile(new URL('../owner.html', import.meta.url), 'utf8'),
  readFile(new URL('../admin.html', import.meta.url), 'utf8'),
  readFile(new URL('../db.js', import.meta.url), 'utf8'),
]);

test('analytics summary and audit log remain owner-only at the API boundary', () => {
  assert.match(server, /app\.get\('\/api\/analytics\/summary',requireOwner/);
  assert.match(server, /app\.get\('\/api\/admin\/audit',requireOwner/);
  assert.match(server, /app\.get\('\/api\/admin\/dashboard',requireOwner/);
});

test('owner audit UI reads the actual audit_logs metadata column and escapes it', () => {
  assert.match(db, /audit_logs[\s\S]{0,300}metadata TEXT/);
  assert.match(server, /INSERT INTO audit_logs \(id,admin_user_id,action,entity_type,entity_id,metadata\)/);
  assert.match(owner, /const metadata=typeof a\.metadata==='string'\?a\.metadata:JSON\.stringify\(a\.metadata\|\|\{\}\)/);
  assert.match(owner, /esc\(metadata\)/);
  assert.doesNotMatch(owner, /a\.details/);
});

test('ordinary admin workspace does not expose owner analytics, audit, backups or user administration tabs', () => {
  assert.match(admin, /function visibleTabs\(\)\{return \['games','packs','news','tutorials','tickets','ownerReports','incentives','vip','clubOrders'\]/);
  assert.match(server, /app\.get\('\/api\/analytics\/summary',requireOwner/);
  assert.match(server, /app\.get\('\/api\/admin\/users',requireOwner/);
  assert.match(server, /app\.get\('\/api\/admin\/backups',requireOwner/);
});

test('analytics cancelled/rejected VIP order metric matches its display label', () => {
  assert.match(server, /status IN \('cancelled','rejected'\) THEN 1 ELSE 0 END\) failed_vip_orders/);
  assert.match(owner, /Rejected\/cancelled VIP orders/);
});

test('analytics exposes UTC period bounds and does not claim MySQL timezone verification', () => {
  assert.match(server, /timezone:'UTC',database_timezone_verified:false/);
  assert.match(owner, /MySQL timezone verified: '\+\(d\.database_timezone_verified\?'yes':'not yet'\)/);
});

test('analytics event ingestion keeps the event allowlist and metadata allowlist', () => {
  assert.match(server, /if\(!ANALYTICS_EVENT_NAMES\.has\(name\)\)return send\(res,422,'INVALID_EVENT_NAME'\)/);
  assert.match(server, /if\(!ANALYTICS_META_KEYS\.has\(key\)\)continue/);
  assert.match(server, /split\(\/\[\?\#\]\/\)\[0\]/);
});
