import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const notes = [];
const required = [
  'server.js', 'db.js', 'index.html', 'gt-unified.js', 'package.json', '.env.example',
  'CPANEL_DEPLOYMENT.md', 'BEFORE_PURCHASE_CHECKLIST_FA.md', 'RELEASE_CHECKLIST.md', 'RUBIKA_BOT_SETUP.md',
  'ZARINPAL_SETUP.md', 'telegram-bot.js', 'rubika-bot.js', 'migrations/003_mysql_complete_schema.sql',
  'tests/rubika-webhook.test.mjs', 'tests/order-services.test.mjs', 'tests/backup-validation.test.mjs', 'backup-validation.js', 'tests/mysql-key-column.test.mjs',
  'tests/mysql-errors.test.mjs', 'tests/mysql-schema-init-order.test.mjs', 'tests/telegram-bot.test.mjs', 'tests/production-config.test.mjs', 'scripts/verify-production-config.mjs', 'scripts/check-mysql-schema.mjs', 'scripts/audit-schema-consistency.mjs', 'scripts/audit-migration-safety.mjs'
];
for (const rel of required) if (!fs.existsSync(path.join(root, rel))) failures.push(`Missing required file: ${rel}`);

let pkg;
for (const rel of ['package.json', 'manifest.webmanifest']) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
    if (rel === 'package.json') pkg = data;
    console.log(`[PASS] Valid JSON: ${rel}`);
  } catch (error) { failures.push(`Invalid JSON ${rel}: ${error.message}`); }
}
if (pkg) {
  for (const name of ['test', 'audit:offline', 'verify:cpanel', 'check:mysql', 'verify:rubika', 'verify:telegram', 'verify:production-config', 'test:production-config', 'test:mysql-schema-init-order', 'audit:schema-consistency', 'audit:migration-safety']) {
    if (!pkg.scripts?.[name]) failures.push(`Missing npm script: ${name}`);
  }
  console.log(`[INFO] Package ${pkg.name || '(unnamed)'} version ${pkg.version || '(unknown)'}`);
}

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'uploads') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else if (/\.(?:js|mjs)$/.test(ent.name)) out.push(full);
  }
  return out;
}
const serverSource = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
const serviceWorkerSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
if (!/const\s+hashToken\s*=/.test(serverSource)) failures.push('Password reset token hash helper is missing.');
if (!serviceWorkerSource.includes("u.pathname.startsWith('/api/')")) failures.push('Service worker must bypass API requests.');
if (!serviceWorkerSource.includes("u.searchParams.has('reset')")) failures.push('Service worker must bypass password-reset URLs.');
if (!serverSource.includes("app.post('/api/admin/owner-reports'")) failures.push('Admin-to-owner report endpoint is missing.');
if (!serverSource.includes("app.post('/api/admin/moderation/users/:id/block'")) failures.push('Temporary user moderation endpoint is missing.');
if (!serverSource.includes("req.user.role!=='owner'&&r.admin_user_id!==req.user.id")) failures.push('Owner report ownership guard is missing.');
if (!serverSource.includes('await expireTemporaryRestriction(candidate.id)')) failures.push('Temporary restrictions must expire before login.');
if (!serverSource.includes('data.tables.sessions=activeSession?[activeSession]:[]')) failures.push('Backup restore must not reactivate stale sessions.');
if (!serverSource.includes('validateBackupPayload(data,BACKUP_TABLES)')) failures.push('Backup restore must validate the full backup before deleting data.');
const backupStart = serverSource.indexOf('async function createBackupSnapshot');
const backupEnd = serverSource.indexOf("app.post('/api/admin/backups'", backupStart);
const backupSource = backupStart >= 0 && backupEnd > backupStart ? serverSource.slice(backupStart, backupEnd) : '';
if (!backupSource.includes('await db.transaction(async tx=>') || !backupSource.includes('for(const t of BACKUP_TABLES)data.tables[t]=serializeBackupRows(await tx.all') || !backupSource.includes('validateBackupPayload(data,BACKUP_TABLES)') || !backupSource.includes('collectUploadAssetReferences(tx)')) failures.push('Backup creation must snapshot every DB table and its upload references in one all-or-nothing transaction.');
if (!serverSource.includes('Multiple owner accounts exist. Resolve owner roles manually')) failures.push('Owner initialization must fail closed when multiple owner accounts exist.');
if (!serverSource.includes('No owner account exists. Set OWNER_USER, OWNER_EMAIL and OWNER_PASSWORD') || !serverSource.includes("if(process.env.NODE_ENV==='production')throw new Error(message);console.warn(message);return}")) failures.push('Production must not start without an owner account/password.');
if (!serverSource.includes('const claimed=await tx.run(\'UPDATE password_resets SET used_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP\'')) failures.push('Password reset tokens must be consumed atomically to prevent concurrent reuse.');
if (!serverSource.includes('Object.prototype.hasOwnProperty.call(data.tables,t)')) failures.push('Restore must preserve tables absent from older backups.');
if (!serverSource.includes("Cache-Control', 'no-store, private, max-age=0") && !serverSource.includes("Cache-Control','no-store, private, max-age=0")) failures.push('Password-reset page should set no-store response headers.');
const indexSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (indexSource.includes("'${attr(")) failures.push('HTML-escaped values must not be inserted directly into single-quoted JavaScript handler arguments; use handlerArg().');
if (indexSource.includes("onclick='openContentModal(${JSON.stringify")) failures.push('Admin content editor must not serialize database rows directly into inline event-handler attributes.');
if (!indexSource.includes('function openContentModalFromRow(')) failures.push('Admin content editing must resolve selected rows from the in-memory cache instead of embedding raw JSON in handlers.');
if (!indexSource.includes("history.replaceState({},'',location.pathname)")) failures.push('Password reset token should be removed from the address bar after reading it.');
const sourceFiles = walk(root);
for (const file of sourceFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) failures.push(`Syntax check failed: ${path.relative(root, file)}: ${(result.stderr || result.stdout).trim()}`);
}
console.log(`[${failures.length ? 'INFO' : 'PASS'}] JavaScript syntax checked: ${sourceFiles.length} files`);

// Also parse inline JavaScript in every project HTML file. This catches syntax
// regressions that node --check on standalone .js/.mjs files cannot see.
function walkHtml(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === 'uploads') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkHtml(full));
    else if (/\.html?$/i.test(ent.name)) out.push(full);
  }
  return out;
}
let inlineScriptCount = 0;
for (const file of walkHtml(root)) {
  const source = fs.readFileSync(file, 'utf8');
  for (const match of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attrs = match[1] || '';
    const code = match[2] || '';
    if (/\bsrc\s*=/i.test(attrs) || !code.trim()) continue;
    const type = attrs.match(/\btype\s*=\s*(["'])(.*?)\1/i)?.[2]?.trim().toLowerCase();
    if (type && !['text/javascript', 'application/javascript', 'module', ''].includes(type)) continue;
    inlineScriptCount++;
    try { new vm.Script(code, { filename: `${path.relative(root, file)}#inline-script-${inlineScriptCount}` }); }
    catch (error) { failures.push(`Inline script syntax failed: ${path.relative(root, file)} #${inlineScriptCount}: ${error.message}`); }
  }
}
console.log(`[${failures.length ? 'FAIL' : 'PASS'}] Inline JavaScript syntax checked: ${inlineScriptCount} blocks across HTML files`);

const indexPath = path.join(root, 'index.html');
if (fs.existsSync(indexPath)) {
  const html = fs.readFileSync(indexPath, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, '');
  const ids = [...html.matchAll(/\bid\s*=\s*(["'])(.*?)\1/gi)].map(m => m[2]).filter(Boolean);
  const seen = new Set();
  const dupes = new Set();
  for (const id of ids) { if (seen.has(id)) dupes.add(id); seen.add(id); }
  if (dupes.size) failures.push(`Duplicate HTML id(s): ${[...dupes].join(', ')}`);
  const refs = [...html.matchAll(/\b(?:src|href)\s*=\s*(["'])(.*?)\1/gi)].map(m => m[2]);
  const missing = [];
  for (const ref of refs) {
    if (!ref || /^(?:https?:|data:|mailto:|tel:|#|javascript:)/i.test(ref)) continue;
    const clean = ref.split(/[?#]/, 1)[0].replace(/^\//, '');
    if (!clean || clean.startsWith('api/') || clean.startsWith('uploads/')) continue;
    if (!fs.existsSync(path.join(root, clean))) missing.push(ref);
  }
  if (missing.length) failures.push(`Missing local HTML reference(s): ${missing.join(', ')}`);
  console.log(`[${dupes.size || missing.length ? 'FAIL' : 'PASS'}] HTML static check: ${ids.length} IDs, ${refs.length} local/remote references`);
}

if (fs.existsSync(path.join(root, '.env'))) failures.push('A real .env file is present in the project root; remove it from release archives.');
else notes.push('No root .env file found; .env.example is a template only.');
if (!fs.existsSync(path.join(root, 'package-lock.json'))) notes.push('package-lock.json is absent; use npm install --omit=dev, not npm ci.');
if (!fs.existsSync(path.join(root, 'node_modules'))) notes.push('node_modules is absent in this archive; dependency installation and live startup were not tested by this script.');
for (const note of notes) console.log(`[NOTE] ${note}`);
if (failures.length) {
  for (const failure of failures) console.error(`[FAIL] ${failure}`);
  console.error(`Offline audit failed: ${failures.length} issue(s).`);
  process.exit(1);
}
console.log('Offline audit passed. This does not replace live MySQL, cPanel/HTTPS, bot webhook, or payment testing.');
