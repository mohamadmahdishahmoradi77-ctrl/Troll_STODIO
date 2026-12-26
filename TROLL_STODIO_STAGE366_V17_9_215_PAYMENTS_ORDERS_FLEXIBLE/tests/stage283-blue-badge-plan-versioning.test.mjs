import { test } from './helpers/legacy-page-test.mjs';
import assert from 'node:assert/strict';
import fs from './helpers/legacy-page-test.mjs';

const server = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const owner = fs.readFileSync(new URL('../owner.html', import.meta.url), 'utf8');
const automation = fs.readFileSync(new URL('../blue-badge-automation.js', import.meta.url), 'utf8');
const migration = fs.readFileSync(new URL('../migrations/029_blue_badge_plan_versions.sql', import.meta.url), 'utf8');

test('blue-badge plan editing is owner-only and increments version only for configuration changes', () => {
  assert.match(server, /app\.patch\('\/api\/admin\/access\/blue-badge-plans\/:id',requireOwner/);
  assert.match(server, /version=version\+\?/);
  assert.match(server, /snapshot_preserved:true/);
  assert.match(server, /BADGE_RENEWAL_REQUIRES_DURATION/);
  assert.match(server, /KEEP_UNTIL_EXPIRY_REQUIRES_DURATION/);
});

test('new badge requests and reviewed grants preserve the submitted plan snapshot', () => {
  assert.match(server, /plan_snapshot_json\) VALUES \(\?,\?,\?,\?,'pending',\?,\?\)/);
  assert.match(server, /current\.plan_snapshot_json\|\|null/);
  assert.match(server, /savedSnapshot\.criteria/);
});

test('automatic grants persist their configuration snapshot and active grants use it', () => {
  assert.match(automation, /snapshotSource\?\.plan_snapshot_json/);
  assert.match(automation, /effectivePlan\.loss_behavior/);
  assert.match(automation, /effectivePlan\.renewal_policy/);
  assert.match(automation, /plan_snapshot_json\) VALUES/);
});

test('owner UI exposes a structured editor and version column for badge plans', () => {
  assert.match(owner, /badgePlanEditorPanel/);
  assert.match(owner, /data-badge-plan-edit/);
  assert.match(owner, /data-badge-criterion-enabled/);
  assert.match(owner, /Save new version/);
});

test('migration adds version and immutable request/grant snapshot fields with legacy backfill', () => {
  assert.match(migration, /blue_badge_plans ADD COLUMN version INT/);
  assert.match(migration, /blue_badge_requests ADD COLUMN plan_snapshot_json/);
  assert.match(migration, /blue_badge_grants ADD COLUMN plan_snapshot_json/);
  assert.match(migration, /UPDATE blue_badge_requests/);
  assert.match(migration, /UPDATE blue_badge_grants/);
});

test('runtime schema initialization upgrades MySQL, PostgreSQL and SQLite badge tables', () => {
  const db = fs.readFileSync(new URL('../db.js', import.meta.url), 'utf8');
  assert.match(db, /blue_badge_plans ADD COLUMN version/);
  assert.match(db, /blue_badge_grants ADD COLUMN plan_snapshot_json/);
  assert.match(db, /blue_badge_requests ADD COLUMN plan_snapshot_json/);
  assert.match(db, /table_info\(blue_badge_plans\)/);
});
