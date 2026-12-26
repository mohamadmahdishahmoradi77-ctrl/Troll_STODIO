import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const db = await readFile(new URL('../db.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
assert.match(db, /CREATE TABLE IF NOT EXISTS site_status \(\x5c`key\x5c` VARCHAR\(191\) PRIMARY KEY/);
assert.match(db, /CREATE TABLE IF NOT EXISTS site_settings \(\x5c`key\x5c` VARCHAR\(191\) PRIMARY KEY/);
assert.match(server, /INSERT INTO site_status \(`key`,status,message\)/);
assert.match(server, /WHERE `key`=\?/);
assert.match(server, /ORDER BY `key`/);
assert.match(server, /ON CONFLICT\(`key`\) DO UPDATE SET/);
console.log('SQL reserved-column compatibility checks passed.');

assert.match(db, /UPDATE tickets SET status='investigating' WHERE status IN \(\'new\',\'open\',\'pending\'\)/);
assert.match(db, /UPDATE tickets SET status='closed' WHERE status='resolved'/);
console.log('Legacy ticket status normalization checks passed.');
