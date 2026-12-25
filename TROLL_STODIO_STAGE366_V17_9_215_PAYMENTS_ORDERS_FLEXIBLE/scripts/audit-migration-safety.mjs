import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationDir = path.join(root, 'migrations');
const files = fs.readdirSync(migrationDir).filter(name => /^\d+_.*\.sql$/i.test(name)).sort();
const numbers = files.map(name => Number(name.match(/^(\d+)/)[1]));
const uniqueNumbers = new Set(numbers);
const gaps = [];
if (numbers.length) for (let n = Math.min(...numbers); n <= Math.max(...numbers); n++) if (!uniqueNumbers.has(n)) gaps.push(n);
const missingPrerequisites = [1, 2].filter(n => !uniqueNumbers.has(n));
const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
const cpanel = fs.readFileSync(path.join(root, 'CPANEL_DEPLOYMENT.md'), 'utf8');
const migration003 = fs.readFileSync(path.join(migrationDir, '003_mysql_complete_schema.sql'), 'utf8');
const migration006 = fs.readFileSync(path.join(migrationDir, '006_remove_oversized_games_search_index.sql'), 'utf8');
const migration033 = fs.readFileSync(path.join(migrationDir, '033_club_store_item_scheduling.sql'), 'utf8');
const migration034 = fs.readFileSync(path.join(migrationDir, '034_incentive_plan_participant_limit.sql'), 'utf8');
const migration035 = fs.readFileSync(path.join(migrationDir, '035_incentive_plan_reward_cap.sql'), 'utf8');
const migration036 = fs.readFileSync(path.join(migrationDir, '036_incentive_plan_media_image.sql'), 'utf8');
const migration037 = fs.readFileSync(path.join(migrationDir, '037_club_store_purchase_reservations.sql'), 'utf8');
const migration038 = fs.readFileSync(path.join(migrationDir, '038_club_events.sql'), 'utf8');
const migration039 = fs.readFileSync(path.join(migrationDir, '039_club_level_history.sql'), 'utf8');
const migration001 = fs.readFileSync(path.join(migrationDir, '001_users.sql'), 'utf8');
const migration002 = fs.readFileSync(path.join(migrationDir, '002_user_interactions.sql'), 'utf8');
const issues = [];
if (new Set(numbers).size !== numbers.length) issues.push('Duplicate migration numbers exist.');
if (missingPrerequisites.length) issues.push('Required baseline migrations 001/002 are missing.');
if (!/CREATE TABLE IF NOT EXISTS users/i.test(migration001)) issues.push('Migration 001 does not create the users table.');
for (const table of ['favorites', 'tickets', 'notifications', 'ratings', 'reviews']) {
  if (!new RegExp('CREATE TABLE IF NOT EXISTS\\s+' + table + '\\b', 'i').test(migration002)) issues.push(`Migration 002 does not create required table ${table}.`);
}
if (!/Safe to run after 001\/002/i.test(migration003)) issues.push('Migration 003 does not document its prerequisites.');
if (!/001_users\.sql/.test(cpanel) || !/002_user_interactions\.sql/.test(cpanel)) issues.push('The cPanel guide does not list baseline migrations 001/002.');
for (const n of [7, 8, 9, 10, 11]) if (!files.some(name => name.startsWith(String(n).padStart(3, '0') + '_')) || !cpanel.includes(`migrations/${String(n).padStart(3, '0')}_`)) issues.push(`Migration ${String(n).padStart(3, '0')} is missing or not listed in the cPanel guide.`);
for (const name of files) if (!cpanel.includes(`migrations/${name}`)) issues.push(`Migration ${name} is not documented in CPANEL_DEPLOYMENT.md.`);
if (/private download endpoint[^\n]*not implemented/i.test(cpanel)) issues.push('cPanel guide still claims that private download endpoints are not implemented.');
if (!/api\/games\/:id\/downloads\/:downloadId/.test(cpanel) || !/api\/tutorials\/:id\/download/.test(cpanel)) issues.push('cPanel guide does not document both private download endpoints.');
if (!/information_schema\.statistics/i.test(migration006) || !/DROP INDEX idx_games_search ON games/i.test(migration006)) issues.push('Migration 006 lacks the expected guarded legacy-index removal.');
if (!/information_schema\.COLUMNS/i.test(migration033) || !/COLUMN_NAME='starts_at'/i.test(migration033) || !/COLUMN_NAME='ends_at'/i.test(migration033)) issues.push('Migration 033 does not safely add both Club Store scheduling columns.');
if (!/information_schema\.COLUMNS/i.test(migration034) || !/COLUMN_NAME='participant_limit'/i.test(migration034) || !/COLUMN_NAME='participant_count'/i.test(migration034)) issues.push('Migration 034 does not safely add the participant limit and counter columns.');
if (!/information_schema\.COLUMNS/i.test(migration035) || !/COLUMN_NAME='reward_limit'/i.test(migration035) || !/COLUMN_NAME='reward_count'/i.test(migration035) || !/COLUMN_NAME='reward_slot_reserved_at'/i.test(migration035)) issues.push('Migration 035 does not safely add reward cap and reservation columns.');
if (!/information_schema\.COLUMNS/i.test(migration036) || !/COLUMN_NAME='image_id'/i.test(migration036)) issues.push('Migration 036 does not safely add the incentive media image reference.');
if (!/information_schema\.COLUMNS/i.test(migration037) || !/COLUMN_NAME='purchase_limit_lock_version'/i.test(migration037) || !/COLUMN_NAME='inventory_reserved'/i.test(migration037)) issues.push('Migration 037 does not safely add Club Store reservation fields.');
if (!/CREATE TABLE IF NOT EXISTS club_events/i.test(migration038) || !/CREATE TABLE IF NOT EXISTS club_event_registrations/i.test(migration038) || !/UNIQUE KEY uq_club_event_user\(event_id,user_id\)/i.test(migration038)) issues.push('Migration 038 does not define idempotent Club event and unique user-registration tables.');
if (!/CREATE TABLE IF NOT EXISTS club_level_history/i.test(migration039) || !/UNIQUE KEY uq_club_level_history_idempotency\(idempotency_key\)/i.test(migration039)) issues.push('Migration 039 does not define an idempotent Club level history ledger.');
const result = {
  ok: issues.length === 0,
  migrationFiles: files,
  migrationNumbers: numbers,
  numberingGaps: gaps,
  missingPrerequisites: missingPrerequisites.map(n => String(n).padStart(3, '0')),
  baselineMigrationsPresent: !missingPrerequisites.length && /001_users\.sql/.test(cpanel) && /002_user_interactions\.sql/.test(cpanel),
  issues
};
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exit(1);
console.log('Migration safety audit passed: baseline migrations 001/002 are present; existing-database upgrades still require backup and schema review.');
