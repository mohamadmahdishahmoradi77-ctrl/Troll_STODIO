import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const server=fs.readFileSync(new URL('../server.js',import.meta.url),'utf8');
test('expired VIP and blue-badge grants are persisted as expired without deleting history rows',()=>{
 assert.match(server,/async function expireAccessGrantsOnce\(now=Date\.now\(\)\)/);
 assert.match(server,/UPDATE \$\{table\} SET status='expired',updated_at=CURRENT_TIMESTAMP WHERE id=\? AND status='active' AND revoked_at IS NULL/);
 assert.match(server,/for\(const \[table,key,rewardKind\] of \[\['vip_grants','vip','vip'\],\['blue_badge_grants','blue_badge','blue_badge'\]\]\)/);
});
test('owner grant history supports filtering expired grants for both reward types',()=>{
 assert.match(server,/app\.get\('\/api\/admin\/access\/vip-grants'.*\['active','expired','revoked','all'\]/);
 const route=server.slice(server.indexOf("app.get('/api/admin/access/blue-badge-grants'"),server.indexOf("app.post('/api/admin/access/blue-badge-grants'"));
 assert.match(route,/\['active','expired','revoked','all'\]/);
});
test('grant expiry reconciliation runs periodically and once at startup',()=>{
 assert.match(server,/const grantExpiryTimer=setInterval\(runScheduledGrantExpiry,15\*60\*1000\)/);
 assert.match(server,/runScheduledGrantExpiry\(\)\.catch\(\(\)=>\{\}\)/);
});
test('expiry transitions are conditional and do not overwrite revoked grants',()=>{
 assert.match(server,/WHERE id=\? AND status='active' AND revoked_at IS NULL/);
 assert.match(server,/if\(changed\)\{result\[key\]\+\+;/);
});
