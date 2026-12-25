import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const checker = fs.readFileSync(path.join(root, 'scripts/check-mysql-schema.mjs'), 'utf8');
const requiredBlock = checker.match(/const requiredTables = \[([\s\S]*?)\n\];/)?.[1];
if (!requiredBlock) {
  console.error('Schema consistency audit failed: requiredTables checklist not found in MySQL checker.');
  process.exit(1);
}
const required = [...requiredBlock.matchAll(/'([^']+)'/g)].map(match => match[1]);
const sources = ['db.js', 'rubika-bot.js', 'telegram-bot.js'].map(file => ({
  file,
  text: fs.readFileSync(path.join(root, file), 'utf8')
}));
const declared = new Map();
for (const source of sources) {
  const regex = /CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?\s+`?([a-zA-Z0-9_]+)`?/gi;
  for (const match of source.text.matchAll(regex)) {
    const table = match[1].toLowerCase();
    if (!declared.has(table)) declared.set(table, []);
    declared.get(table).push(source.file);
  }
}
const missing = required.filter(table => !declared.has(table));
const duplicates = required.filter((table, i) => required.indexOf(table) !== i);
const result = { ok: missing.length === 0 && duplicates.length === 0, requiredTableCount: required.length, runtimeDeclaredTableCount: declared.size, missingFromRuntimeSchema: missing, duplicateChecklistEntries: [...new Set(duplicates)] };
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exit(1);
console.log('Schema consistency audit passed: every required checker table has a runtime CREATE TABLE declaration.');
